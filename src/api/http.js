// 取数基础设施：带超时的 fetch（正文读取也计入超时）与错误归一。
// 宿主 fetch 预算：每 Worker 4 并发、60s/请求；响应在被消费前一直占槽位，所以必须读完 body。

export const errorText = (error) => {
  if (!error) return "未知错误";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message || String(error);
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
};

export const fetchWithTimeout = async (url, init = {}, timeoutMs = 12_000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const body = await response.arrayBuffer();
    return new Response(body.byteLength ? body : null, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  } finally {
    clearTimeout(timer);
  }
};

/** 取 JSON；429 给出限流提示，非 2xx 带上服务端消息。 */
export const requestJSON = async (url, init, rateLimitMessage) => {
  const response = await fetchWithTimeout(url, init);
  if (response.status === 429 && rateLimitMessage) throw new Error(rateLimitMessage);
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`HTTP ${response.status}${body ? `：${body.slice(0, 120)}` : ""}`);
  }
  return await response.json();
};

/** 取 JSON，但对非 JSON 错误页给出明确提示（中转站常见 502 HTML）。 */
export const requestJSONLoose = async (url, init, timeoutMs) => {
  const response = await fetchWithTimeout(url, init, timeoutMs);
  const text = await response.text().catch(() => "");
  let json = null;
  try {
    const parsed = text ? JSON.parse(text) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) json = parsed;
  } catch {
    // 非 JSON 响应留给下面的错误分支
  }
  if (!response.ok) {
    const err = json?.error;
    const message =
      (typeof err === "object" ? asText(err?.message) : asText(err)) ??
      asText(json?.message) ??
      asText(json?.detail);
    throw new Error(message ? `HTTP ${response.status}：${message}` : `HTTP ${response.status}`);
  }
  if (!json) throw new Error("接口未返回有效 JSON，请检查地址与路径");
  return json;
};

export const asNumber = (value) => {
  if (value === null || value === undefined || value === "") return undefined;
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};

export const asText = (value) => (typeof value === "string" && value.trim() ? value.trim() : undefined);

/** 各种时间表示 → Unix 秒。 */
export const asSeconds = (value) => {
  const n = asNumber(value);
  if (n !== undefined && n > 0) return n < 10_000_000_000 ? n : Math.round(n / 1000);
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? Math.round(parsed / 1000) : undefined;
};

/** 用量百分比：只保留下界。TokenBar 的 usedPercent 允许 >100（超用），显示 min(round,999)%。 */
export const clampPct = (value) => Math.round(Math.max(0, value) * 100) / 100;

/** 凭据缺失的判定：文件不存在 / 未登录 / 未配置。 */
export const isMissing = (message) =>
  /ENOENT|空文件|not found|no such file|does not exist|cannot find the (file|path)|尚未登录|未配置凭据/i.test(message);
