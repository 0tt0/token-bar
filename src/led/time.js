// 时间与百分比口径。纯函数，无宿主依赖。
import { clampPercent } from "./theme.js";
// 规则取自 TokenBar 的 Shared/Model.swift（已重置归零）与 Shared/DotMatrix.swift（fitTime / rightText）。
import { textWidth } from "./glyphs.js";

/** 已重置的窗口强制归零，即使数据源还没推新数字。 */
export const usedNow = (w, now) => {
  if (!w) return 0;
  return w.resetsAt != null && w.resetsAt <= now ? 0 : w.usedPercent ?? 0;
};

/** 显示用百分比：四舍五入，上限 999（不做 100 截断）。 */
export const percentText = (pct) => `${Math.min(Math.round(pct), 999)}%`;

/** 填充比例：先 clamp 到 0–100，再交给 Grid.fill 四舍五入到列数。 */
export const fillFraction = (pct) => clampPercent(pct) / 100;

/**
 * 剩余时间文本。
 *   <1 天 → "3:41"（时不补零，分补两位）
 *   ≥1 天 → long ? "6D8H" : "6D"
 *   已重置 → "OK"；无 resetsAt → "--:--"
 */
export const timeLeft = (w, now, long = true) => {
  if (!w || w.resetsAt == null) return "--:--";
  if (w.resetsAt <= now) return "OK";
  const s = Math.max(0, Math.floor(w.resetsAt - now));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return long ? `${d}D${h}H` : `${d}D`;
  return `${h}:${String(m).padStart(2, "0")}`;
};

/** 放不下长格式就降级成 "6D"。 */
export const fitTime = (w, now, cols, k = 2) => {
  const long = timeLeft(w, now, true);
  return textWidth(long, k) + 4 > cols ? timeLeft(w, now, false) : long;
};

/** 面板 / 行外的等宽倒计时：<1 天 "3:53:56"，≥1 天 "4D 12H"。 */
export const countdown = (w, now) => {
  // 与 TokenBar 的 NotchCountdown 一致：只有 resetsAt 在未来才倒计时，
  // 无 resetsAt 或已重置都显示 "--:--"（点阵屏那边才是 "OK"）
  if (!w || w.resetsAt == null || w.resetsAt <= now) return "--:--";
  const s = Math.max(0, Math.floor(w.resetsAt - now));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  if (d > 0) return `${d}D ${String(h).padStart(2, "0")}H`;
  return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
};
