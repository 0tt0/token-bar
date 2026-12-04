// 四个内置源：Claude Code / Codex / Gemini / Grok。
// 端点、凭据发现与刷新流程取自 aiusage.bar（Apache-2.0），窗口口径改成本仓的 makeWindow。
import { readFileText, readJSONFile, readCredential, secret, userName } from "../host.js";
import { requestJSON, errorText, asNumber, asText, asSeconds, clampPct } from "./http.js";
import { makeProvider, makeWindow, failedProvider, HOUR, DAY } from "./model.js";

const CLAUDE_CLIENT_ID = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
const CODEX_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const DEFAULT_CLAUDE_PATH = "~/.claude/.credentials.json";
const DEFAULT_CODEX_PATH = "~/.codex/auth.json";
const GEMINI_PATH = "~/.gemini/oauth_creds.json";
const GROK_PATH = "~/.grok/auth.json";

export const BUILTIN_IDS = ["claude", "codex", "gemini", "grok"];

export const NAMES = { claude: "Claude", codex: "Codex", gemini: "Gemini", grok: "Grok" };

export const USAGE_URLS = {
  claude: "https://claude.ai/settings/usage",
  codex: "https://chatgpt.com/settings/usage?tab=overview",
  gemini: "https://gemini.google.com",
  grok: "https://grok.com",
};

const HINTS = {
  claude: "运行 claude 登录，或在设置里粘贴凭据",
  codex: "运行 codex login",
  gemini: "运行 gemini 完成 Google 登录",
  grok: "运行 grok 登录",
};

const CLAUDE_PLANS = { pro: "Pro", max: "Max", team: "Team", enterprise: "Enterprise" };
const CODEX_PLANS = {
  free: "Free", go: "Go", plus: "Plus", pro: "Pro", prolite: "Pro Lite", team: "Team", enterprise: "Enterprise", edu: "Edu",
};

const formatCents = (cents) => {
  const dollars = cents / 100;
  return `$${cents % 100 ? dollars.toFixed(2) : dollars.toFixed(0)}`;
};

/** 凭据缓存：同一份原始凭据不重复解析 / 刷新。 */
let claudeCache;
let codexCache;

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
      plan: subType ? CLAUDE_PLANS[subType] : undefined,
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
  throw new Error("未配置凭据");
};

const refreshClaude = async (cred) => {
  if (!cred.refresh) throw new Error("登录已过期，请运行 claude 重新登录");
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: cred.refresh,
    client_id: CLAUDE_CLIENT_ID,
  });
  const data = await requestJSON("https://platform.claude.com/v1/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
  });
  const access = asText(data.access_token);
  if (!access) throw new Error("凭据刷新失败");
  return {
    access,
    refresh: asText(data.refresh_token) ?? cred.refresh,
    expiresAt: Math.round(Date.now() / 1000) + (asNumber(data.expires_in) ?? 3600),
    plan: cred.plan,
  };
};

const fetchClaude = async ({ claudeCredentials }) => {
  const raw = await readClaudeRaw(claudeCredentials || DEFAULT_CLAUDE_PATH);
  let cred = claudeCache?.source === raw ? claudeCache.value : parseClaude(raw);
  if (!cred) throw new Error("凭据格式无效");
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
    windows.push(makeWindow({ id: key, usedPercent: clampPct(used), resetsAt: asSeconds(box.resets_at), span, name }));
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
  if (!windows.length && !extras.length) throw new Error("Claude 未返回配额");
  return makeProvider({ id: "claude", kind: "builtin", name: NAMES.claude, url: USAGE_URLS.claude, plan: cred.plan, windows, extras });
};

const refreshCodex = async (cred) => {
  if (!cred.refresh) throw new Error("Codex 登录已过期，运行 codex login");
  const data = await requestJSON("https://auth.openai.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: CODEX_CLIENT_ID,
      grant_type: "refresh_token",
      refresh_token: cred.refresh,
      scope: "openid profile email",
    }),
  });
  const access = asText(data.access_token);
  if (!access) throw new Error("Codex 刷新失败，运行 codex login");
  return { access, refresh: asText(data.refresh_token) ?? cred.refresh };
};

const parseCodexRateLimit = (rate, prefix, name) => {
  if (!rate || typeof rate !== "object") return [];
  const out = [];
  for (const slot of ["primary_window", "secondary_window"]) {
    const box = rate[slot];
    const used = asNumber(box?.used_percent);
    if (!box || used === undefined) continue;
    const seconds = asNumber(box.limit_window_seconds) ?? 0;
    const resetAfter = asNumber(box.reset_after_seconds);
    out.push(
      makeWindow({
        id: `${prefix}:${seconds || slot}`,
        usedPercent: clampPct(used),
        resetsAt: asSeconds(box.reset_at) ?? (resetAfter !== undefined ? Math.round(Date.now() / 1000) + resetAfter : undefined),
        span: seconds > 0 ? seconds : undefined,
        name,
      }),
    );
  }
  return out;
};

const formatCodexPlan = (raw) => {
  const key = (asText(raw) ?? "").toLowerCase().replace(/^chatgpt_/, "");
  if (!key) return undefined;
  return (
    CODEX_PLANS[key] ??
    key.split("_").filter(Boolean).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ")
  );
};

const fetchCodex = async ({ codexAuth }) => {
  const path = (codexAuth || DEFAULT_CODEX_PATH).trim() || DEFAULT_CODEX_PATH;
  const file = await readJSONFile(path);
  const tokens = file.tokens ?? {};
  const access = asText(tokens.access_token);
  const account = asText(tokens.account_id);
  if (!access) throw new Error("Codex 凭据不完整，运行 codex login");
  const source = JSON.stringify(tokens);
  let cred = codexCache?.source === source ? codexCache.value : { access, refresh: asText(tokens.refresh_token) };
  const load = async (token) => {
    const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
    if (account) headers["ChatGPT-Account-Id"] = account;
    return requestJSON("https://chatgpt.com/backend-api/wham/usage", { headers }, "ChatGPT 正在限流，请稍后重试");
  };
  let data;
  try {
    data = await load(cred.access);
  } catch (error) {
    const message = errorText(error);
    if (!/HTTP 401/.test(message)) {
      if (/HTTP 403/.test(message)) throw new Error("Codex 登录已过期，运行 codex login");
      throw error;
    }
    cred = await refreshCodex(cred);
    codexCache = { source, value: cred };
    data = await load(cred.access);
  }

  const windows = [
    ...parseCodexRateLimit(data.rate_limit, "main"),
    ...parseCodexRateLimit(data.code_review_rate_limit, "review", "Code review"),
  ];
  if (Array.isArray(data.additional_rate_limits)) {
    for (const item of data.additional_rate_limits) {
      if (!item || typeof item !== "object") continue;
      const limitName = asText(item.limit_name) ?? asText(item.metered_feature) ?? "Limit";
      windows.push(...parseCodexRateLimit(item.rate_limit, `extra-${limitName}`, limitName));
    }
  }

  const extras = [];
  const credits = data.credits;
  if (credits && typeof credits === "object") {
    if (credits.unlimited === true) extras.push({ id: "credits", label: "Credits", value: "∞" });
    else {
      const balance = asNumber(credits.balance);
      if (credits.has_credits && balance !== undefined && balance > 0) {
        extras.push({ id: "credits", label: "Credits", value: balance.toLocaleString("en-US", { maximumFractionDigits: 2 }) });
      }
    }
  }
  if (!windows.length && !extras.length) throw new Error("Codex 未返回配额");
  return makeProvider({ id: "codex", kind: "builtin", name: NAMES.codex, url: USAGE_URLS.codex, plan: formatCodexPlan(data.plan_type), windows, extras });
};

const fetchGemini = async () => {
  const file = await readJSONFile(GEMINI_PATH);
  const access = asText(file.access_token);
  if (!access) throw new Error("Gemini 凭据不完整，运行 gemini");
  const expiry = asSeconds(file.expiry_date);
  if (expiry && expiry < Math.round(Date.now() / 1000)) throw new Error("登录已过期");
  const headers = { Authorization: `Bearer ${access}`, "Content-Type": "application/json", Accept: "application/json" };
  let project = asText(file.project_id);
  let tier = "";
  try {
    const assist = await requestJSON("https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist", {
      method: "POST",
      headers,
      body: "{}",
    });
    const projectValue = assist.cloudaicompanionProject;
    if (typeof projectValue === "string") project = projectValue;
    else if (projectValue && typeof projectValue === "object") project = asText(projectValue.id) ?? project;
    tier = asText(assist.currentTier?.name) ?? asText(assist.currentTier?.id) ?? "";
  } catch {
    // 没有 tier 也能读配额
  }
  const quota = await requestJSON("https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota", {
    method: "POST",
    headers,
    body: JSON.stringify(project ? { project } : {}),
  });
  const buckets = Array.isArray(quota.buckets) ? quota.buckets : [];
  // 与 TokenBar 一致：按 family 聚合（pro / flash / lite），每族取最紧的那个桶，
  // 顺序与标签固定为 PRO / FL / LT；不属于这三个 family 的模型直接丢弃。
  const FAMILIES = [["pro", "PRO"], ["flash", "FL"], ["lite", "LT"]];
  const byFamily = new Map(FAMILIES.map(([key]) => [key, []]));
  for (const bucket of buckets) {
    const remaining = asNumber(bucket?.remainingFraction);
    const model = asText(bucket?.modelId);
    if (remaining === undefined || !model) continue;
    const family = /pro/i.test(model) ? "pro" : /flash/i.test(model) ? "flash" : /lite/i.test(model) ? "lite" : null;
    if (!family) continue;
    byFamily.get(family).push({ bucket, remaining });
  }
  const windows = [];
  for (const [family, label] of FAMILIES) {
    const list = byFamily.get(family);
    if (!list.length) continue;
    const tightest = list.reduce((a, b) => (b.remaining < a.remaining ? b : a));
    windows.push(
      makeWindow({
        id: `gemini-${family}`,
        usedPercent: clampPct((1 - tightest.remaining) * 100),
        resetsAt: asSeconds(tightest.bucket.resetTime),
        span: DAY,
        name: label,
      }),
    );
  }
  if (!windows.length) throw new Error("Gemini 未返回配额");
  return makeProvider({ id: "gemini", kind: "builtin", name: NAMES.gemini, url: USAGE_URLS.gemini, plan: tier || undefined, windows });
};

const fetchGrok = async () => {
  const file = await readJSONFile(GROK_PATH);
  let entry;
  for (const [scope, value] of Object.entries(file)) {
    if (!value || typeof value !== "object") continue;
    if (!asText(value.key)) continue;
    if (scope.startsWith("https://auth.x.ai") || scope.includes("/sign-in")) entry = value;
  }
  const access = asText(entry?.key);
  if (!access) throw new Error("Grok 凭据不完整，运行 grok 登录");
  const expiry = asSeconds(entry?.expires_at);
  if (expiry && expiry < Math.round(Date.now() / 1000)) throw new Error("登录已过期");
  const data = await requestJSON("https://cli-chat-proxy.grok.com/v1/billing?format=credits", {
    headers: { Authorization: `Bearer ${access}`, "X-XAI-Token-Auth": "xai-grok-cli", Accept: "application/json" },
  });
  const config = data.config ?? {};
  const used = asNumber(config.creditUsagePercent);
  if (used === undefined) throw new Error("Grok 未返回配额");
  const period = config.currentPeriod ?? {};
  const start = asSeconds(period.start);
  const end = asSeconds(period.end) ?? asSeconds(config.billingPeriodEnd);
  const rawPlan = asText(config.subscriptionTier) ?? asText(data.subscriptionTier);
  const plan = rawPlan
    ? rawPlan.replace(/^grok[_-]?/i, "").split(/[_-]+/).filter(Boolean).map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join(" ") || "Grok"
    : undefined;
  const span = start && end && end > start ? end - start : undefined;
  return makeProvider({
    id: "grok",
    kind: "builtin",
    name: NAMES.grok,
    url: USAGE_URLS.grok,
    plan,
    windows: [makeWindow({ id: "period", usedPercent: clampPct(used), resetsAt: end, span, name: "Cycle" })],
  });
};

const FETCHERS = { claude: fetchClaude, codex: fetchCodex, gemini: fetchGemini, grok: fetchGrok };

/** 取一个内置源；失败时返回带 status 的占位 provider，不抛。 */
export const loadBuiltin = async (id, options = {}) => {
  try {
    return await FETCHERS[id](options);
  } catch (error) {
    return failedProvider({ id, kind: "builtin", name: NAMES[id], url: USAGE_URLS[id], hint: HINTS[id] }, error);
  }
};

export const loadAllBuiltins = (options = {}) => Promise.all(BUILTIN_IDS.map((id) => loadBuiltin(id, options)));
