// Claude Code：钥匙串 / 凭据文件 + 官方 OAuth 用量接口。
import { readFileText, readCredential, secret, userName } from "../../host.js";
import { requestJSON, errorText, asNumber, asText, asSeconds, asPercent } from "../http.js";
import { makeProvider, makeWindow, HOUR, DAY } from "../model.js";
import { NAMES, USAGE_URLS, PATHS } from "./meta.js";

const CLIENT_ID = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
const PLANS = { pro: "Pro", max: "Max", team: "Team", enterprise: "Enterprise" };

/** 同一份凭据不重复解析 / 刷新。 */
let claudeCache;

const formatCents = (cents) => {
  const dollars = cents / 100;
  return `$${cents % 100 ? dollars.toFixed(2) : dollars.toFixed(0)}`;
};

const parseClaude = (raw) => {
  const text = raw.trim();
  if (!text) return undefined;
  if (!text.startsWith("{")) return { access: text };
  try {
    const root = JSON.parse(text);
    const inner = root.claudeAiOauth ?? root.claudeAiOAuth ?? root;
    const access = asText(inner.accessToken) ?? asText(inner.access_token);
    if (!access) return undefined;
    const subType = asText(inner.subscriptionType)?.toLowerCase();
    return {
      access,
      refresh: asText(inner.refreshToken) ?? asText(inner.refresh_token),
      expiresAt: asSeconds(inner.expiresAt ?? inner.expires_at ?? inner.expiry_date),
      plan: subType ? PLANS[subType] : undefined,
    };
  } catch {
    return undefined;
  }
};

/** Claude 凭据：secret 覆盖 → 本地文件 → macOS 钥匙串。 */
const readClaudeRaw = async (credPath) => {
  const override = secret("claude");
  if (override.trim()) return override;
  if (credPath.trim()) {
    try {
      const text = await readFileText(credPath.trim());
      if (text.trim()) return text;
    } catch {
      // 落到钥匙串
    }
  }
  const user = userName();
  const candidates = /^[a-zA-Z0-9._-]+$/.test(user) ? [user, "claude-code-user"] : ["claude-code-user"];
  for (const account of new Set(candidates)) {
    const item = await readCredential("Claude Code-credentials", account);
    if (item) return item;
  }
  throw new Error("No credentials configured");
};

const refreshClaude = async (cred) => {
  if (!cred.refresh) throw new Error("Session expired — run `claude` to sign in again");
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: cred.refresh,
    client_id: CLIENT_ID,
  });
  const data = await requestJSON("https://platform.claude.com/v1/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
  });
  const access = asText(data.access_token);
  if (!access) throw new Error("Could not refresh credentials");
  return {
    access,
    refresh: asText(data.refresh_token) ?? cred.refresh,
    expiresAt: Math.round(Date.now() / 1000) + (asNumber(data.expires_in) ?? 3600),
    plan: cred.plan,
  };
};

export const fetchClaude = async ({ claudeCredentials }) => {
  const raw = await readClaudeRaw(claudeCredentials || PATHS.claude);
  let cred = claudeCache?.source === raw ? claudeCache.value : parseClaude(raw);
  if (!cred) throw new Error("Unrecognised credential format");
  if (cred.expiresAt && cred.expiresAt < Math.round(Date.now() / 1000) + 60 && cred.refresh) {
    cred = await refreshClaude(cred);
    claudeCache = { source: raw, value: cred };
  }
  const load = (access) =>
    requestJSON(
      "https://api.anthropic.com/api/oauth/usage",
      { headers: { Authorization: `Bearer ${access}`, "anthropic-beta": "oauth-2025-04-20", Accept: "application/json" } },
      "Anthropic 正在限流，请稍后重试",
    );
  let data;
  try {
    data = await load(cred.access);
  } catch (error) {
    if (!/HTTP 401/.test(errorText(error)) || !cred.refresh) throw error;
    cred = await refreshClaude(cred);
    claudeCache = { source: raw, value: cred };
    data = await load(cred.access);
  }

  const windows = [];
  const add = (key, span, name, required = false) => {
    const box = data[key];
    const used = asNumber(box?.utilization);
    if (!box || used === undefined) {
      // 上游对 5h / 7d 补 0% 占位（「para 5h e 7d nunca trocarem de lugar」），
      // 否则 five_hour 刚重置消失时 short 模式会错显示成 7D
      if (required) windows.push(makeWindow({ id: key, usedPercent: 0, resetsAt: null, span, name }));
      return;
    }
    windows.push(makeWindow({ id: key, usedPercent: asPercent(used), resetsAt: asSeconds(box.resets_at), span, name }));
  };
  add("five_hour", 5 * HOUR, undefined, true);
  add("seven_day", 7 * DAY, undefined, true);
  add("seven_day_opus", 7 * DAY, "Opus");
  add("seven_day_sonnet", 7 * DAY, "Sonnet");
  add("seven_day_oauth_apps", 7 * DAY, "OAuth apps");

  const extras = [];
  const extraRaw = data.extra_usage;
  const extraUsed = asNumber(extraRaw?.used_credits);
  const extraLimit = asNumber(extraRaw?.monthly_limit);
  if (extraRaw?.is_enabled === true && extraUsed !== undefined && extraLimit !== undefined && extraLimit > 0) {
    extras.push({
      id: "extra-usage",
      label: "Extra usage",
      value: `${formatCents(extraUsed)} / ${formatCents(extraLimit)}`,
    });
  }
  if (!windows.length && !extras.length) throw new Error("Claude returned no quota data");
  return makeProvider({ id: "claude", kind: "builtin", name: NAMES.claude, url: USAGE_URLS.claude, plan: cred.plan, windows, extras });
};
