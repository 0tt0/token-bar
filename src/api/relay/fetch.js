// 取数：按类型请求对应端点，失败落成带 status 的占位 provider（不抛）。
import { requestJSON, fetchText, asNumber, asText, errorText } from "../http.js";
import { failedProvider } from "../model.js";
import { relayId, relayDisplayName, normalizeRelayUrl, normalizeRelayPath } from "./config.js";
import { parseSub2Api, parseNewApiBody, parseOpenRouter, parseGeneric } from "./parse.js";

// ---------- 取数 ----------

const queryJson = (baseUrl, path, headers, timeoutMs) =>
  requestJSON(`${baseUrl}${path.startsWith("/") ? path : `/${path}`}`, { method: "GET", headers }, { loose: true, timeoutMs });

const fetchNewApiSubscriptionUsage = async (baseUrl, headers) => {
  try {
    const json = await queryJson(baseUrl, "/dashboard/billing/usage", headers, 10_000);
    const total = asNumber(json.total_usage);
    return total !== undefined ? total / 100 : undefined;
  } catch {
    return undefined;
  }
};

const fetchRelay = async (relay, token) => {
  const cleanToken = token.trim();
  if (!cleanToken) throw new Error("No API key configured");
  const parsed = normalizeRelayUrl(relay.baseUrl, relay.type);
  if (!parsed) throw new Error("Invalid relay URL");
  const path = normalizeRelayPath(relay.path, relay.type);
  const headers = { Authorization: `Bearer ${cleanToken}`, Accept: "application/json" };
  if (relay.type === "newapi") {
    headers["Content-Type"] = "application/json";
    if (relay.userId.trim()) headers["New-Api-User"] = relay.userId.trim();
  }
  const subHeaders = { ...headers };
  delete subHeaders["New-Api-User"];

  try {
    const json = await queryJson(parsed.baseUrl, path, headers);
    switch (relay.type) {
      case "sub2api":
        return parseSub2Api(relay, json);
      case "newapi": {
        if (isNewApiSubscriptionShape(json)) {
          const usedUsd = await fetchNewApiSubscriptionUsage(parsed.baseUrl, subHeaders);
          return parseNewApiBody(relay, json, usedUsd);
        }
        return parseNewApiBody(relay, json);
      }
      case "openrouter": {
        const data = json.data ?? {};
        let creditsJson;
        if (data.total_credits === undefined && data.total_usage === undefined && data.limit == null && data.limit_remaining == null) {
          try {
            creditsJson = await queryJson(parsed.baseUrl, "/api/v1/credits", headers, 8_000);
          } catch {
            // 普通 OpenRouter key 没有 /credits 权限
          }
        }
        return parseOpenRouter(relay, json, creditsJson);
      }
      default:
        return parseGeneric(relay, json);
    }
  } catch (firstError) {
    if (relay.type === "newapi" && path !== "/dashboard/billing/subscription") {
      try {
        const subJson = await queryJson(parsed.baseUrl, "/dashboard/billing/subscription", subHeaders);
        const usedUsd = await fetchNewApiSubscriptionUsage(parsed.baseUrl, subHeaders);
        return parseNewApiBody(relay, subJson, usedUsd);
      } catch {
        // 保留用户配置路径的错误，语义更贴近他们的设置
      }
    }
    throw firstError;
  }
};

/** 取一个中转站；失败时返回带 status 的占位 provider，不抛。 */
export const loadRelay = async (relay, token) => {
  try {
    return await fetchRelay(relay, token);
  } catch (error) {
    return failedProvider({ id: relayId(relay.id), kind: "relay", name: relayDisplayName(relay), url: relay.baseUrl }, error);
  }
};

/** 添加中转站时探测站点名（best-effort）。 */
export const detectRelaySiteName = async (baseUrl, type) => {
  if (type === "openrouter") return "OpenRouter";
  const parsed = normalizeRelayUrl(baseUrl, type);
  if (!parsed) return null;
  const candidates = [];
  if (type === "newapi") candidates.push(`${parsed.baseUrl}/api/status`);
  candidates.push(`${parsed.baseUrl}/`);
  for (const url of candidates) {
    try {
      const { ok, text } = await fetchText(url, { method: "GET" }, 5_000);
      if (!ok || !text.trim()) continue;
      if (url.endsWith("/api/status")) {
        try {
          const json = JSON.parse(text);
          const name = asText(json.data?.system_name) ?? asText(json.system_name);
          if (name) return name.slice(0, 40);
        } catch {
          // 落到 HTML 标题
        }
      }
      const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text)?.[1];
      const cleaned = title?.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, 40);
      if (cleaned) return cleaned;
    } catch {
      // 探测失败不影响添加
    }
  }
  return null;
};

export { errorText };
