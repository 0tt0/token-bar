// Codex：~/.codex/auth.json + backend-api/wham/usage。
import { readJSONFile } from "../../host.js";
import { requestJSON, errorText, asNumber, asText, asSeconds, asPercent } from "../http.js";
import { makeProvider, makeWindow } from "../model.js";
import { NAMES, USAGE_URLS, PATHS } from "./meta.js";

const CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
/** 同一份凭据不重复解析 / 刷新。 */
let codexCache;

const PLANS = {
  free: "Free", go: "Go", plus: "Plus", pro: "Pro", prolite: "Pro Lite", team: "Team", enterprise: "Enterprise", edu: "Edu",
};

const refreshCodex = async (cred) => {
  if (!cred.refresh) throw new Error("Codex 登录已过期，Run `codex login`");
  const data = await requestJSON("https://auth.openai.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: CLIENT_ID,
      grant_type: "refresh_token",
      refresh_token: cred.refresh,
      scope: "openid profile email",
    }),
  });
  const access = asText(data.access_token);
  if (!access) throw new Error("Codex 刷新失败，Run `codex login`");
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
        usedPercent: asPercent(used),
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
    PLANS[key] ??
    key.split("_").filter(Boolean).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ")
  );
};

export const fetchCodex = async ({ codexAuth }) => {
  const path = (codexAuth || PATHS.codex).trim() || PATHS.codex;
  const file = await readJSONFile(path);
  const tokens = file.tokens ?? {};
  const access = asText(tokens.access_token);
  const account = asText(tokens.account_id);
  if (!access) throw new Error("Codex 凭据不完整，Run `codex login`");
  const source = JSON.stringify(tokens);
  let cred = codexCache?.source === source ? codexCache.value : { access, refresh: asText(tokens.refresh_token) };
  const load = async (token) => {
    const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
    if (account) headers["ChatGPT-Account-Id"] = account;
    return requestJSON("https://chatgpt.com/backend-api/wham/usage", { headers }, { rateLimit: "ChatGPT is rate limiting — try again shortly" });
  };
  let data;
  try {
    data = await load(cred.access);
  } catch (error) {
    const message = errorText(error);
    if (!/HTTP 401/.test(message)) {
      if (/HTTP 403/.test(message)) throw new Error("Codex 登录已过期，Run `codex login`");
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
  if (!windows.length && !extras.length) throw new Error("Codex returned no quota data");
  return makeProvider({ id: "codex", kind: "builtin", name: NAMES.codex, url: USAGE_URLS.codex, plan: formatCodexPlan(data.plan_type), windows, extras });
};
