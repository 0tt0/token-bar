// 中转站的类型元数据、地址归一化、配置与密钥持久化。
import { readJSON, writeJSON } from "../../persist.js";
import { secret, setSecret } from "../../host.js";
import { HOUR, DAY } from "../model.js";

export const RELAYS_STORAGE_KEY = "token-bar:relays:v1";
export const RELAY_TOKENS_SECRET = "relayTokens";
const MAX_SECRET_BYTES = 2560;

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
