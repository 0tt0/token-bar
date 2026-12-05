// 主题：配色、≥85% 变红、按用量着色、点形状与亮度。纯函数，无宿主依赖。
import { clamp } from "es-toolkit/math";
// 数值取自 TokenBar 的 Shared/Theme.swift 与 Shared/UsageViews.swift，见 docs/spec-led.md。

export const RED = "#ff383d";

/** 四个可配颜色：两个内置 AI、文字点、时间面板文字。 */
export const DEFAULT_COLORS = {
  claude: "#9e5cff",
  codex: "#33d9f2",
  text: "#ffffff",
  timer: "#ffffff",
};

/** 未知 AI 的扩展色板，按 id 的稳定哈希取模。 */
export const EXTRA_COLORS = ["#ff9e33", "#59d973", "#ffd940", "#6699ff", "#ff73a6", "#a6e6f2"];

/** 「按用量着色」的三档（60% / 85% 两道门槛）。 */
export const LEVEL_COLORS = { low: "#38ff6b", mid: "#ffc71a", high: RED };

/** UI 强调色（开关、分段、状态灯）。改一处即可整体换色。 */
export const UI = { accent: "#ffb31a", ok: "#38ff6b", warn: "#ffc71a", error: RED, muted: "#ffffff66" };

/** 设置里的预设色板（覆盖内置四源默认色及常用强调色）。 */
export const SWATCHES = ["#9e5cff", "#ed29c2", "#33d9f2", "#38ff6b", "#ffd940", "#ff9e33", "#ff4545", "#ffffff"];

/** djb2，跨进程稳定。 */
const MASK = (1n << 64n) - 1n;
const SIGN = 1n << 63n;
const SPAN = 1n << 64n;

/**
 * djb2，与 TokenBar 的 `unicodeScalars.reduce(5381) { ($0 &* 33) &+ Int($1.value) }` 逐位一致。
 * 关键是 **Int64 溢出回绕**：早期用 32 位截断，gemini / grok 等 id 会落到不同的扩展色上。
 * 返回绝对值（BigInt）。
 */
export const hash = (s) => {
  let h = 5381n;
  for (const c of String(s)) {
    h = (h * 33n + BigInt(c.codePointAt(0))) & MASK;
    if (h >= SIGN) h -= SPAN; // 回到有符号 Int64
  }
  return h < 0n ? -h : h;
};

/** AI 身份色：内置优先用主题色，其余用扩展色板。 */
export const baseColor = (id, colors = {}) =>
  DEFAULT_COLORS[id] ?? colors[id] ?? EXTRA_COLORS[Number(hash(id) % BigInt(EXTRA_COLORS.length))];

/**
 * 填充色。levelColors 开启时按用量分档并禁用 warnRed（与 TokenBar 一致）。
 * @param {number} pct 已用百分比（0–100）
 */
export const fillColor = (base, pct, { levelColors = false, warnRed = true } = {}) => {
  if (levelColors) return pct < 60 ? LEVEL_COLORS.low : pct < 85 ? LEVEL_COLORS.mid : LEVEL_COLORS.high;
  if (warnRed && pct >= 85) return RED;
  return base;
};

/** 点径：圆点 0.84×点距，方点 0.78×点距（圆角 0.22×边长）。 */
export const dotSize = (dot, round = true) => dot * (round ? 0.84 : 0.78);

/** 各 surface 的填充 / 熄灭透明度（行越薄越亮）。 */
export const ALPHA = {
  device: { field: 0.62, off: 0.1, dim: 0.72 },
  timer: { field: 0.35, off: 0.06, dim: 0.72 },
  line: { field: 0.75, off: 0.13, dim: 0.72 },
  slim: { field: 0.65, off: 0.1, dim: 0.72 },
  mini: { field: 0.78, off: 0.15, dim: 0.72 },
};

/** 用量百分比夹到 0–100（填充比例与点亮点数用）。 */
export const clampPercent = (value) => clamp(value ?? 0, 0, 100);
