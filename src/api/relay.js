// 自定义 AI 中转站：sub2api / new-api / one-api / OpenRouter / 通用。
// 端点与解析取自 aiusage.bar（Apache-2.0），输出改成本仓的窗口模型：
//   有百分比窗口 → windows；只有余额 → balance（点阵屏走「BAL」布局）。
import { requestJSONLoose, fetchWithTimeout, asNumber, asText, asSeconds, clampPct, errorText } from "./http.js";
import { makeProvider, makeWindow, failedProvider, HOUR, DAY } from "./model.js";
import { secret, setSecret, deleteSecret } from "../host.js";
import { readJSON, writeJSON } from "../persist.js";

export const RELAYS_STORAGE_KEY = "token-bar:relays:v1";
export const RELAY_TOKENS_SECRET = "relayTokens";
const MAX_SECRET_BYTES = 2560;
const NEWAPI_QUOTA_PER_USD = 500_000;

export const RELAY_TYPES = ["sub2api", "newapi", "openrouter", "generic"];

export const RELAY_META = {
  sub2api: { label: "sub2api", defaultPath: "/v1/usage" },
  newapi: { label: "new-api / one-api", defaultPath: "/api/user/self" },
  openrouter: { label: "OpenRouter", defaultPath: "/api/v1/key", defaultBaseUrl: "https://openrouter.ai" },
  generic: { label: "Generic", defaultPath: "/v1/usage" },
};

/** 静态授权里已经有的 origin：这些中转站不需要动态申请。 */
export const STATIC_ORIGINS = new Set([
  "https://api.anthropic.com",
  "https://platform.claude.com",
  "https://chatgpt.com",
  "https://auth.openai.com",
  "https://cloudcode-pa.googleapis.com",
  "https://cli-chat-proxy.grok.com",
  "https://openrouter.ai",
]);

/** 金额：点阵字模只有 $ 和 ∞，其它货币用单位字母。 */
export const currencySymbol = (unit) => {
  switch (String(unit ?? "").trim().toUpperCase()) {
    case "USD":
    case "$":
      return "$";
    default:
      return null;
  }
};

export const formatAmount = (value, unit = "USD") => {
  const text = value.toFixed(2);
  const symbol = currencySymbol(unit);
  if (symbol) return `${symbol}${text}`;
  const u = String(unit ?? "").trim().toUpperCase() || "USD";
  return `${text} ${u}`;
};

const formatDateShort = (ts) => {
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** "daily" / "5h" / "30d" 之类 → 秒。 */
export const parseWindowSpan = (raw) => {
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s) return undefined;
  if (s === "daily" || s === "day") return DAY;
  if (s === "weekly" || s === "week") return 7 * DAY;
  if (s === "monthly" || s === "month") return 30 * DAY;
  const match = /^(\d+(?:\.\d+)?)\s*(m|min|h|hr|d|w)$/.exec(s);
  if (!match) return undefined;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return undefined;
  switch (match[2]) {
    case "m":
    case "min":
      return Math.round(amount * 60);
    case "h":
    case "hr":
      return Math.round(amount * HOUR);
    case "d":
      return Math.round(amount * DAY);
    case "w":
      return Math.round(amount * 7 * DAY);
    default:
      return undefined;
  }
};

/** 归一化中转站地址：只保留 origin + 路径（去掉尾斜杠与查询串）。 */
export const normalizeRelayUrl = (raw, type) => {
  const trimmed = String(raw ?? "").trim();
  const candidate = !trimmed && type === "openrouter" ? RELAY_META.openrouter.defaultBaseUrl : trimmed;
  if (!candidate) return null;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (!parsed.hostname || parsed.username || parsed.password) return null;
  const pathname = parsed.pathname.replace(/\/+$/, "");
  return {
    baseUrl: `${parsed.origin}${pathname}`,
    origin: parsed.origin,
    hostname: parsed.hostname,
    isHttp: parsed.protocol === "http:",
  };
};

export const normalizeRelayPath = (raw, type) => {
  const value = String(raw ?? "").trim() || RELAY_META[type].defaultPath;
  return value.startsWith("/") ? value : `/${value}`;
};

export const relayId = (id) => `relay:${id}`;

export const relayDisplayName = (relay) => {
  if (relay.name.trim()) return relay.name.trim();
  if (relay.type === "openrouter") return "OpenRouter";
  try {
    return new URL(relay.baseUrl).hostname;
  } catch {
    return relay.baseUrl || RELAY_META[relay.type].label;
  }
};

export const newRelayId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// ---------- 配置与密钥 ----------

export const loadRelayConfigs = () => {
  const raw = readJSON(RELAYS_STORAGE_KEY, []);
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { type, id } = item;
    if (!RELAY_TYPES.includes(type)) continue;
    const parsed = normalizeRelayUrl(item.baseUrl ?? "", type);
    if (!id || !parsed) continue;
    out.push({
      id,
      type,
      name: asText(item.name) ?? "",
      baseUrl: parsed.baseUrl,
      path: normalizeRelayPath(item.path ?? "", type),
      userId: asText(item.userId) ?? "",
    });
  }
  return out;
};

export const saveRelayConfigs = (relays) => writeJSON(RELAYS_STORAGE_KEY, relays);

/** 所有中转站的 API Key 存在同一个 secret 里（JSON），上限 2560 字节。 */
export const readRelayTokens = () => {
  const raw = secret(RELAY_TOKENS_SECRET);
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const map = {};
    for (const [k, v] of Object.entries(parsed)) if (typeof v === "string" && v.trim()) map[k] = v.trim();
    return map;
  } catch {
    return {};
  }
};

export const writeRelayTokens = async (tokens) => {
  const clean = {};
  for (const [k, v] of Object.entries(tokens)) {
    const trimmed = String(v ?? "").trim();
    if (trimmed) clean[k] = trimmed;
  }
  if (!Object.keys(clean).length) {
    await deleteSecret(RELAY_TOKENS_SECRET);
    return;
  }
  const encoded = JSON.stringify(clean);
  if (new TextEncoder().encode(encoded).byteLength > MAX_SECRET_BYTES) {
    throw new Error(`中转站密钥总大小超出系统钥匙串上限（${MAX_SECRET_BYTES} 字节）`);
  }
  await setSecret(RELAY_TOKENS_SECRET, encoded);
};

// ---------- 解析 ----------

const pctOf = (used, limit) => (limit === undefined || limit <= 0 ? undefined : clampPct(((used ?? 0) / limit) * 100));

const relayError = (json, fallback) => {
  const err = json.error;
  const message = (typeof err === "object" ? asText(err?.message) : asText(err)) ?? asText(json.message);
  return message || fallback;
};

/** 汇总：windows + extras → provider；只有余额时落到 balance。 */
const buildRelay = (relay, { plan, windows = [], extras = [] }) => {
  const summary = extras.find((e) => e.summary) ?? extras.find((e) => e.id === "remaining" || e.id === "balance");
  const balance = !windows.length && summary ? { text: summary.value } : null;
  return makeProvider({
    id: relayId(relay.id),
    kind: "relay",
    name: relayDisplayName(relay),
    plan,
    url: relay.baseUrl,
    windows,
    balance,
    extras: extras.filter((e) => e !== summary || !balance),
  });
};

export const parseSub2Api = (relay, json) => {
  if (json.error || json.isValid === false) throw new Error(relayError(json, "API Key 无效或查询失败"));
  const unit = asText(json.unit) ?? "USD";
  const windows = [];
  const extras = [];
  let plan = asText(json.planName);

  // 1. 订阅模式：日 / 周 / 月窗口
  if (json.subscription && typeof json.subscription === "object") {
    const sub = json.subscription;
    const weeklyStart = asSeconds(sub.weekly_window_start);
    const addSubWindow = (key, span, usedVal, limitVal, resetsAt) => {
      const limit = asNumber(limitVal);
      const used = asNumber(usedVal) ?? 0;
      const pct = pctOf(used, limit);
      if (pct === undefined) return;
      windows.push(makeWindow({ id: key, usedPercent: pct, resetsAt, span }));
      extras.push({ id: `${key}-detail`, label: key.replace(/^sub-/, ""), value: `${formatAmount(used, unit)} / ${formatAmount(limit, unit)}` });
    };
    addSubWindow("sub-daily", DAY, sub.daily_usage_usd, sub.daily_limit_usd);
    addSubWindow("sub-weekly", 7 * DAY, sub.weekly_usage_usd, sub.weekly_limit_usd, weeklyStart ? weeklyStart + 7 * DAY : undefined);
    addSubWindow("sub-monthly", 30 * DAY, sub.monthly_usage_usd, sub.monthly_limit_usd);

    const remaining = asNumber(json.remaining);
    if (remaining !== undefined && remaining < 0) extras.push({ id: "remaining", label: "Remaining", value: "∞", summary: true });
    else if (remaining !== undefined) extras.push({ id: "remaining", label: "Remaining", value: formatAmount(remaining, unit), summary: true });
    else if (!windows.length) extras.push({ id: "remaining", label: "Remaining", value: "∞", summary: true });

    const expiresAt = asSeconds(sub.expires_at);
    if (expiresAt) extras.push({ id: "expires", label: "Expires", value: formatDateShort(expiresAt) });
    return buildRelay(relay, { plan: plan ?? "Subscription", windows, extras });
  }

  // 2. Key 配额模式
  if (json.quota && typeof json.quota === "object") {
    const q = json.quota;
    const qUnit = asText(q.unit) ?? unit;
    const limit = asNumber(q.limit);
    const used = asNumber(q.used);
    const remaining = asNumber(q.remaining);
    const pct = pctOf(used, limit);
    if (pct !== undefined) {
      windows.push(makeWindow({ id: "quota", usedPercent: pct, name: "Quota" }));
      const rem = remaining !== undefined ? Math.max(0, remaining) : Math.max(0, limit - (used ?? 0));
      extras.push({ id: "quota-detail", label: "Quota", value: `${formatAmount(rem, qUnit)} / ${formatAmount(limit, qUnit)}` });
    }
    if (remaining !== undefined) extras.push({ id: "remaining", label: "Remaining", value: formatAmount(remaining, qUnit), summary: true });
    else if (!windows.length && used !== undefined) extras.push({ id: "used", label: "Used", value: formatAmount(used, qUnit), summary: true });
    return buildRelay(relay, { plan: plan ?? "Quota", windows, extras });
  }

  // 3. 速率限制窗口
  if (Array.isArray(json.rate_limits) && json.rate_limits.length > 0) {
    for (const item of json.rate_limits) {
      if (!item || typeof item !== "object") continue;
      const winName = asText(item.window) ?? "Limit";
      const span = parseWindowSpan(winName);
      const limit = asNumber(item.limit);
      const used = asNumber(item.used);
      const pct = pctOf(used, limit);
      if (pct !== undefined) {
        windows.push(makeWindow({ id: `rl-${winName}`, usedPercent: pct, resetsAt: asSeconds(item.reset_at), span, name: span ? undefined : winName }));
        extras.push({ id: `rl-${winName}-detail`, label: winName, value: `${formatAmount(used ?? 0, unit)} / ${formatAmount(limit, unit)}` });
      } else {
        extras.push({ id: `rl-${winName}`, label: winName, value: used !== undefined ? formatAmount(used, unit) : "∞", summary: !extras.length });
      }
    }
    return buildRelay(relay, { plan: plan ?? "Rate limit", windows, extras });
  }

  // 4. 钱包余额
  const remaining = asNumber(json.remaining ?? json.balance);
  if (remaining === undefined) throw new Error("sub2api 未返回余额数据");
  if (plan === "钱包余额") plan = undefined;
  extras.push({ id: "balance", label: "Balance", value: remaining < 0 ? "∞" : formatAmount(remaining, unit), summary: true });
  return buildRelay(relay, { plan, windows, extras });
};

const isNewApiSubscriptionShape = (json) =>
  json.hard_limit_usd !== undefined || json.soft_limit_usd !== undefined || json.system_hard_limit_usd !== undefined;

/** new-api 的 /api/usage/token 返回内部配额单位（500,000 = $1）。 */
const scaleTokenUsageAmount = (value, useQuotaUnits) =>
  value === undefined ? undefined : useQuotaUnits ? value / NEWAPI_QUOTA_PER_USD : value;

const parseNewApiSubscription = (relay, json, usedUsd) => {
  const err = relayError(json, "");
  if (err) throw new Error(err);
  const total = asNumber(json.hard_limit_usd) ?? asNumber(json.soft_limit_usd) ?? asNumber(json.system_hard_limit_usd);
  if (total === undefined) throw new Error("未返回订阅额度");
  const windows = [];
  const extras = [];
  if (usedUsd !== undefined && total > 0) {
    const remaining = Math.max(0, total - usedUsd);
    windows.push(makeWindow({ id: "subscription", usedPercent: clampPct((usedUsd / total) * 100), name: "Subscription" }));
    extras.push({ id: "remaining", label: "Remaining", value: formatAmount(remaining, "USD"), summary: true });
  } else {
    extras.push({ id: "total", label: "Total", value: formatAmount(total, "USD"), summary: true });
  }
  const accessUntil = asSeconds(json.access_until);
  if (accessUntil) extras.push({ id: "expires", label: "Expires", value: formatDateShort(accessUntil) });
  return buildRelay(relay, { plan: "Subscription", windows, extras });
};

export const parseNewApiBody = (relay, json, subscriptionUsedUsd) => {
  if (isNewApiSubscriptionShape(json)) return parseNewApiSubscription(relay, json, subscriptionUsedUsd);
  const ok = json.success === true || json.code === true;
  if (!ok) throw new Error(asText(json.message) ?? "查询失败");
  const data = json.data ?? {};
  const windows = [];
  const extras = [];

  // /api/usage/token 形状
  if (data.total_available !== undefined || data.total_used !== undefined || data.unlimited_quota !== undefined) {
    const rawGranted = asNumber(data.total_granted);
    const rawUsed = asNumber(data.total_used);
    const rawAvailable = asNumber(data.total_available);
    const nums = [rawGranted, rawUsed, rawAvailable].filter((n) => n !== undefined && n > 0);
    const useQuotaUnits =
      data.object === "token_usage" || (nums.length > 0 && nums.every(Number.isInteger) && Math.max(...nums) >= 1000);
    const granted = scaleTokenUsageAmount(rawGranted, useQuotaUnits);
    const used = scaleTokenUsageAmount(rawUsed, useQuotaUnits);
    const available = scaleTokenUsageAmount(rawAvailable, useQuotaUnits);
    const unlimited = Boolean(data.unlimited_quota);
    const tokenName = asText(data.name);

    if (unlimited) {
      extras.push({ id: "remaining", label: "Remaining", value: "∞", summary: true });
      if (used !== undefined) extras.push({ id: "used", label: "Used", value: formatAmount(used, "USD") });
    } else {
      const total = granted ?? (available !== undefined && used !== undefined ? available + used : undefined);
      const pct = pctOf(used, total);
      if (pct !== undefined) {
        windows.push(makeWindow({ id: "token-quota", usedPercent: pct, name: tokenName ?? "Token" }));
        const rem = available !== undefined ? Math.max(0, available) : Math.max(0, total - (used ?? 0));
        extras.push({ id: "token-detail", label: tokenName ?? "Token", value: `${formatAmount(rem, "USD")} / ${formatAmount(total, "USD")}` });
      }
      if (available !== undefined) extras.push({ id: "remaining", label: "Remaining", value: formatAmount(available, "USD"), summary: true });
      else if (used !== undefined) extras.push({ id: "used", label: "Used", value: formatAmount(used, "USD"), summary: true });
    }
    const expiresAt = asSeconds(data.expires_at);
    if (expiresAt) extras.push({ id: "expires", label: "Expires", value: formatDateShort(expiresAt) });
    return buildRelay(relay, { plan: tokenName, windows, extras });
  }

  // /api/user/self 形状（账户余额）
  const quota = asNumber(data.quota);
  const usedQuota = asNumber(data.used_quota);
  if (quota === undefined && usedQuota === undefined) throw new Error("未返回账户额度信息");
  if (!(data.status === undefined || data.status === null || data.status === 1)) throw new Error("账户已被禁用");
  const group = asText(data.group);
  const plan = group && group.toLowerCase() !== "default" ? group : undefined;
  if (quota !== undefined) extras.push({ id: "balance", label: "Balance", value: formatAmount(quota / NEWAPI_QUOTA_PER_USD, "USD"), summary: true });
  if (usedQuota !== undefined) extras.push({ id: "used", label: "Used", value: formatAmount(usedQuota / NEWAPI_QUOTA_PER_USD, "USD"), summary: quota === undefined });
  return buildRelay(relay, { plan, windows, extras });
};

export const parseOpenRouter = (relay, json, creditsJson) => {
  if (json.error) throw new Error(relayError(json, "OpenRouter 查询失败"));
  const data = json.data;
  if (!data || typeof data !== "object") throw new Error("OpenRouter 未返回有效数据");
  const windows = [];
  const extras = [];

  // 直接是 /api/v1/credits 形状
  if (data.total_credits !== undefined || data.total_usage !== undefined) {
    const total = asNumber(data.total_credits);
    const used = asNumber(data.total_usage);
    const remaining = total !== undefined && used !== undefined ? Math.max(0, total - used) : total;
    const pct = pctOf(used, total);
    if (pct !== undefined) {
      windows.push(makeWindow({ id: "credits", usedPercent: pct, name: "Credits" }));
      extras.push({ id: "credits-detail", label: "Credits", value: `${formatAmount(used ?? 0, "USD")} / ${formatAmount(total, "USD")}` });
    }
    if (remaining !== undefined) extras.push({ id: "remaining", label: "Remaining", value: formatAmount(remaining, "USD"), summary: true });
    return buildRelay(relay, { plan: "Credits", windows, extras });
  }

  let limit = asNumber(data.limit);
  let remaining = asNumber(data.limit_remaining);
  let used = asNumber(data.usage);
  const creditsData = creditsJson?.data;
  if (limit === undefined && remaining === undefined && creditsData) {
    const totalCredits = asNumber(creditsData.total_credits);
    const totalUsage = asNumber(creditsData.total_usage);
    if (totalCredits !== undefined) {
      limit = totalCredits;
      if (totalUsage !== undefined) {
        used = totalUsage;
        remaining = Math.max(0, totalCredits - totalUsage);
      } else remaining = totalCredits;
    }
  }

  const resetSpan = parseWindowSpan(asText(data.limit_reset) ?? "");
  const isFree = Boolean(data.is_free_tier);
  // 周期重置的 key：limit - limit_remaining 更接近本期用量
  const windowUsed = limit !== undefined && remaining !== undefined ? Math.max(0, limit - remaining) : used;
  const pct = pctOf(windowUsed, limit);
  if (pct !== undefined) {
    windows.push(
      makeWindow({
        id: resetSpan ? `limit-${resetSpan}` : "limit",
        usedPercent: pct,
        span: resetSpan,
        name: resetSpan ? undefined : "Limit",
      }),
    );
    const rem = remaining !== undefined ? Math.max(0, remaining) : Math.max(0, limit - (windowUsed ?? 0));
    extras.push({ id: "limit-detail", label: "Limit", value: `${formatAmount(rem, "USD")} / ${formatAmount(limit, "USD")}` });
  }
  if (remaining !== undefined) extras.push({ id: "remaining", label: "Remaining", value: formatAmount(remaining, "USD"), summary: true });
  else extras.push({ id: "remaining", label: "Remaining", value: "∞", summary: true });
  if (used !== undefined && !windows.length) extras.push({ id: "used", label: "Used", value: formatAmount(used, "USD") });
  return buildRelay(relay, { plan: isFree ? "Free" : undefined, windows, extras });
};

export const parseGeneric = (relay, json) => {
  const isValid = json.is_active ?? json.isValid ?? true;
  if (isValid === false) throw new Error(asText(json.message) ?? "API Key 无效");
  const quota = json.quota && typeof json.quota === "object" ? json.quota : {};
  const unit = asText(json.unit) ?? asText(quota.unit) ?? "USD";
  const remaining = asNumber(json.remaining ?? quota.remaining ?? json.balance);
  const used = asNumber(quota.used ?? json.used);
  const limit = asNumber(quota.limit ?? json.limit);
  const windows = [];
  const extras = [];
  const pct = pctOf(used, limit);
  if (pct !== undefined) {
    windows.push(makeWindow({ id: "quota", usedPercent: pct, name: "Quota" }));
    const rem = remaining !== undefined ? Math.max(0, remaining) : Math.max(0, limit - (used ?? 0));
    extras.push({ id: "quota-detail", label: "Quota", value: `${formatAmount(rem, unit)} / ${formatAmount(limit, unit)}` });
  }
  if (remaining !== undefined) extras.push({ id: "remaining", label: "Remaining", value: formatAmount(remaining, unit), summary: true });
  else if (used !== undefined && !windows.length) extras.push({ id: "used", label: "Used", value: formatAmount(used, unit), summary: true });
  const note = asText(json.extra);
  if (note) extras.push({ id: "note", label: "Note", value: note });
  if (!windows.length && !extras.length) throw new Error("未解析到余额或额度字段");
  return buildRelay(relay, { plan: asText(json.planName), windows, extras });
};

// ---------- 取数 ----------

const queryJson = (baseUrl, path, headers, timeoutMs) =>
  requestJSONLoose(`${baseUrl}${path.startsWith("/") ? path : `/${path}`}`, { method: "GET", headers }, timeoutMs);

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
  if (!cleanToken) throw new Error("未配置 API Key");
  const parsed = normalizeRelayUrl(relay.baseUrl, relay.type);
  if (!parsed) throw new Error("中转站地址无效");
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
      const response = await fetchWithTimeout(url, { method: "GET" }, 5_000);
      if (!response.ok) continue;
      const text = await response.text();
      if (!text.trim()) continue;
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
