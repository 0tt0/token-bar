// Provider / 窗口模型：把各家接口归一成 TokenBar 的窗口口径（百分比 + 重置时间 + 窗口长度）。
// 时间一律用 Unix 秒；窗口顺序按「短窗在前」排，UI 只取前两个上屏。

export const HOUR = 3600;
export const DAY = 86400;

/**
 * 窗口长度 → 短标签（TokenBar 口径：5h / 7d / 1d / 30d / 1M）。
 * @param {number} seconds 窗口长度
 */
export const spanLabel = (seconds) => {
  if (!seconds || seconds <= 0) return null;
  const minutes = seconds / 60;
  if (minutes < 60) return `${Math.round(minutes)}M`;
  if (minutes < 1440) return `${Math.round(minutes / 60)}H`;
  if (minutes <= 43200) return `${Math.round(minutes / 1440)}D`;
  return `${Math.round(minutes / 43200)}M`;
};

/**
 * 造一个窗口。
 * @param {object} o
 * @param {string} o.id
 * @param {number} o.usedPercent 已用百分比
 * @param {number} [o.resetsAt] Unix 秒
 * @param {number} [o.span] 窗口长度（秒）
 * @param {string} [o.name] 无 span 时的标签来源（模型名 / 配额名）
 */
export const makeWindow = ({ id, usedPercent, resetsAt, span, name }) => ({
  id,
  label: spanLabel(span) ?? (name ? String(name).toUpperCase().slice(0, 8) : String(id).toUpperCase().slice(0, 8)),
  usedPercent,
  resetsAt: resetsAt ?? null,
  windowMinutes: span ? Math.round(span / 60) : null,
});

/** 短窗在前；同长度保持数据源给出的顺序（Claude 的 seven_day 要排在 opus / sonnet 之前）。 */
export const sortWindows = (windows) =>
  [...windows].sort((a, b) => {
    const sa = a.windowMinutes ?? Number.POSITIVE_INFINITY;
    const sb = b.windowMinutes ?? Number.POSITIVE_INFINITY;
    return sa - sb;
  });

/**
 * 造一个 provider。
 * @param {object} o
 * @param {"builtin"|"relay"} o.kind
 * @param {"ok"|"missing"|"error"} o.status
 * @param {Array<object>} [o.windows]
 * @param {{text: string}} [o.balance] 余额型：没有百分比窗口，只有余额
 * @param {Array<{id: string, label: string, value: string}>} [o.extras] 详情里的非窗口指标
 */
export const makeProvider = ({ id, kind, name, status = "ok", plan, url, windows = [], balance = null, extras = [], error, hint, updatedAt }) => ({
  id,
  kind,
  name,
  status,
  plan: plan ?? null,
  url: url ?? null,
  windows: sortWindows(windows),
  balance: balance ?? null,
  extras,
  error: error ?? null,
  hint: hint ?? null,
  updatedAt: updatedAt ?? Math.round(Date.now() / 1000),
});

/** 取数失败时的占位 provider。 */
export const failedProvider = ({ id, kind, name, url, hint }, error) => {
  const message = typeof error === "string" ? error : error?.message ?? String(error);
  return makeProvider({
    id,
    kind,
    name,
    url,
    hint,
    status: /ENOENT|空文件|not found|no such file|does not exist|cannot find the (file|path)|尚未登录|未配置凭据/i.test(message) ? "missing" : "error",
    error: message,
  });
};
