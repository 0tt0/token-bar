// 设备屏页面：123×31 固定网格，左块（用量）68 列 / 间隙 3 列 / 右块（时间）52 列。
import { clamp } from "es-toolkit/math";
// 单窗口 = 一整块 31 行；双窗口 = 两条 14 行带，中间 3 行空。数值见 docs/spec-led.md。
import { Grid } from "./grid.js";
import { paint, withinBudget } from "./paint.js";
import { textWidth, GLYPH_HEIGHT } from "./glyphs.js";
import { fillColor, ALPHA } from "./theme.js";
import { usedNow, percentText, fillFraction, fitTime } from "./time.js";

export const COLS = { total: 123, left: 68, gap: 3, right: 52 };
export const ROWS = { full: 31, band: 14, gap: 3 };
/** 大百分比与倒计时的放大倍数；标签用 1。 */
export const BIG = 2;

/** 一页的点行数。 */
export const pageRows = (count) =>
  count > 1 ? ROWS.band * count + ROWS.gap * (count - 1) : ROWS.full;

/** 点距：受宽度与可用高度共同约束，最小 1。 */
export const pageDot = (width, rows, height) => {
  const byWidth = width / COLS.total;
  const byHeight = height ? height / rows : Infinity;
  return Math.max(1, Math.min(byWidth, byHeight));
};

/** 余额型源的大字：k=2 放不下就降 k=1，再放不下截掉小数。 */
const balanceText = (text, cols) => {
  if (textWidth(text, BIG) + 6 <= cols) return { text, k: BIG };
  if (textWidth(text, 1) + 6 <= cols) return { text, k: 1 };
  const head = text.replace(/[.,]\d+$/, "");
  return { text: head, k: textWidth(head, BIG) + 6 <= cols ? BIG : 1 };
};

/** 单窗口左块（68×31）：名称行 y=3 · 大百分比 y=13。 */
const leftSingle = (win, name, balance, now) => {
  const g = new Grid(COLS.left, ROWS.full);
  const pct = usedNow(win, now);
  g.fill(fillFraction(pct));
  const label = (win?.label ?? "").toUpperCase();
  g.center(balance ? `${name} BAL` : label ? `${name} ${label}` : name, 3, 1);
  if (balance) {
    const big = balanceText(balance.text, COLS.left);
    g.center(big.text, 13, big.k);
  } else {
    g.center(win ? percentText(pct) : "--", 13, BIG);
  }
  return g;
};

/** 单窗口右块（52×31）：倒计时 y=1 · 第二行 y=17。 */
const rightSingle = (win, now) => {
  const g = new Grid(COLS.right, ROWS.full);
  if (!win) {
    g.center("OFF", 1, BIG);
    g.center("LINE", 17, BIG);
    return g;
  }
  g.center(fitTime(win, now, COLS.right, BIG), 1, BIG);
  g.center(win.resetsAt != null && win.resetsAt <= now ? "NEW" : "LEFT", 17, BIG);
  return g;
};

/** 双窗口的每条带：左块 68×14（标签 x=3 · 大百分比右对齐），右块 52×14（倒计时居中）。 */
const band = (win, now) => {
  const left = new Grid(COLS.left, ROWS.band);
  const pct = usedNow(win, now);
  left.fill(fillFraction(pct));
  const big = percentText(pct);
  const bigX = COLS.left - 3 - textWidth(big, BIG);
  const label = (win?.label ?? "").toUpperCase();
  // 标签与大百分比会撞时让位（窄标签优先保数字）
  if (label && 3 + textWidth(label, 1) + 5 <= bigX) left.draw(label, 3, 4, 1);
  left.draw(big, bigX, 0, BIG);

  const right = new Grid(COLS.right, ROWS.band);
  right.center(fitTime(win, now, COLS.right, BIG), 0, BIG);
  return { left, right, pct };
};

/**
 * 画一页设备屏。
 * @param {object} o
 * @param {number} o.width 可用宽度（DIP）
 * @param {number} [o.height] 可用高度（DIP），不给则按宽度定点距
 * @param {Array<object>} [o.windows] 0–2 个窗口
 * @param {string} [o.name] 源名称（点阵只认大写 A–Z / 数字 / 少量符号）
 * @param {string} o.color 身份色
 * @param {{text: string}} [o.balance] 余额型源：只有余额、没有百分比窗口
 * @param {number} o.now Unix 秒
 * @param {{levelColors?: boolean, warnRed?: boolean, round?: boolean, glow?: number, text?: string, timer?: string}} [o.theme]
 * @returns {{commands: Array<object>, width: number, height: number, dot: number}}
 */
export const drawPage = (options) => {
  const { width, height } = options;
  const wins = options.balance ? [] : (options.windows ?? []).slice(0, 2);
  const count = Math.max(1, wins.length);
  const baseRows = pageRows(count);
  // 点距受宽度与「基础行数下的高度」共同约束；高度有富余时**加行**（内容居中），不缩小点（TokenBar 的做法）
  const dot = Math.max(1, Math.min(width / COLS.total, height ? height / baseRows : Infinity));
  const wantRows = height ? clamp(Math.floor(height / dot), baseRows, baseRows * 2) : baseRows;
  const glow = options.theme?.glow ?? 1;

  let rows = wantRows;
  let commands = compose({ ...options, windows: wins, dot, rows, glow });
  // 预算守卫：加行后超了就退回基础行数，再超就砍辉光层
  if (!withinBudget(commands)) {
    rows = baseRows;
    commands = compose({ ...options, windows: wins, dot, rows, glow });
    if (!withinBudget(commands)) commands = compose({ ...options, windows: wins, dot, rows, glow: 0 });
  }
  return { commands, dot, rows, width: dot * COLS.total, height: dot * rows };
};

/** 按给定行数与辉光强度生成一页命令；内容在富余行里垂直居中。 */
const compose = ({ windows, name = "", color, balance = null, now, theme = {}, dot, rows }) => {
  const { levelColors = false, warnRed = true, round = true, glow = 1, text = "#ffffff", timer = "#ffffff" } = theme;
  const count = Math.max(1, windows.length);
  const baseRows = pageRows(count);
  const offset = Math.floor((rows - baseRows) / 2) * dot;
  const commands = [];
  const rightLeft = (COLS.left + COLS.gap) * dot;

  const timerGlow = glow * 0.6;
  const cornerRadius = 2.5;

  if (count === 1) {
    const win = windows[0] ?? null;
    const pct = usedNow(win, now);
    const field = fillColor(color, pct, { levelColors, warnRed });
    commands.push(
      ...paint(leftSingle(win, name.toUpperCase(), balance, now), {
        top: offset, dot, color: field, textColor: text, ...ALPHA.device, glow, round, cornerRadius,
      }),
      ...paint(rightSingle(balance ? { resetsAt: null } : win, now), {
        left: rightLeft, top: offset, dot, color: timer, textColor: timer, ...ALPHA.timer, glow: timerGlow, round, cornerRadius,
      }),
    );
  } else {
    windows.forEach((win, i) => {
      const top = offset + i * dot * (ROWS.band + ROWS.gap);
      const { left, right, pct } = band(win, now);
      const field = fillColor(color, pct, { levelColors, warnRed });
      commands.push(
        ...paint(left, { top, dot, color: field, textColor: text, ...ALPHA.device, glow, round, cornerRadius }),
        ...paint(right, { left: rightLeft, top, dot, color: timer, textColor: timer, ...ALPHA.timer, glow: timerGlow, round, cornerRadius }),
      );
    });
  }
  return commands;
};

/** 点阵键面：只有字形点（无背景点），返回 Grid。 */
export const keyGrid = (text) => {
  const g = new Grid(Math.max(1, textWidth(text, 1)), GLYPH_HEIGHT);
  return g.draw(text, 0, 0);
};
