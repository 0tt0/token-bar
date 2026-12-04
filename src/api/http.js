// 取数基础设施：带超时的 fetch、JSON 归一、数值/时间解析。
// 宿主限制：每 Worker 4 并发、60s/请求，响应在被读完前一直占槽位，所以必须读完 body。
import { clamp } from "es-toolkit/math";

const TIMEOUT_MS = 12_000;

/**
 * 带超时的 fetch。先把 body 读成 ArrayBuffer 再重建 Response，
 * 保证槽位立即释放（宿主的 4 并发是按请求占的，不是按 body）。
 */
export const fetchText = async (url, init = {}, timeoutMs = TIMEOUT_MS) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    return { ok: response.ok, status: response.status, text: await response.text() };
  } finally {
    clearTimeout(timer);
  }
};

/** 服务端错误消息：error / error.message / message / detail 取第一个非空。 */
const serverMessage = (json) => {
  const err = json?.error;
  return asText(typeof err === "object" ? err?.message : err) ?? asText(json?.message) ?? asText(json?.detail);
};

/**
 * 取 JSON。`loose` 用于中转站：502 常回 HTML，需要把非 JSON 也说清楚。
 * @returns {Promise<object>}
 */
export const requestJSON = async (url, init, { rateLimit, loose = false, timeoutMs = TIMEOUT_MS } = {}) => {
  const { ok, status, text } = await fetchText(url, init, timeoutMs);
  if (status === 429 && rateLimit) throw new Error(rateLimit);

  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  const valid = json && typeof json === "object" && !Array.isArray(json);

  if (!ok) {
    const detail = valid ? serverMessage(json) : undefined;
    throw new Error(detail ? `HTTP ${status}: ${detail}` : `HTTP ${status}${loose || !valid ? "" : `: ${text.slice(0, 120)}`}`);
  }
  if (!valid) throw new Error(loose ? "Response is not valid JSON — check the URL and path" : `HTTP ${status}: unexpected response`);
  return json;
};

export const asNumber = (value) => {
  if (value === null || value === undefined || value === "") return undefined;
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};

export const asText = (value) => (typeof value === "string" && value.trim() ? value.trim() : undefined);

/** 各种时间表示 → Unix 秒（秒 / 毫秒 / ISO 字符串）。 */
export const asSeconds = (value) => {
  const n = asNumber(value);
  if (n !== undefined && n > 0) return n < 10_000_000_000 ? n : Math.round(n / 1000);
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? Math.round(parsed / 1000) : undefined;
};

/** 用量百分比：只保留下界。TokenBar 允许 >100（超用），显示 min(round, 999)%。 */
export const asPercent = (value) => Math.round(Math.max(0, value) * 100) / 100;

export const clampPercent = (value) => clamp(value, 0, 100);

export const errorText = (error) => {
  if (!error) return "Unknown error";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message || String(error);
  return String(error);
};
