// 窄布局变体：Notch 行、Widget 细行与面板、菜单栏 LED 条与 12 点环。纯函数，无宿主依赖。
import { clamp } from "es-toolkit/math";
import { clampPercent } from "./theme.js";
import { Grid, DIM } from "./grid.js";
import { textWidth, GLYPH_HEIGHT } from "./glyphs.js";
import { usedNow, percentText, fillFraction, timeLeft } from "./time.js";

/** 点阵显示名：大写取前 8 字符。 */
export const shortName = (name) => String(name ?? "").toUpperCase().slice(0, 8);

/** 内置源的缩写是硬编码的（tokenbar 的 KNOWN 表），其它取去空格后前 2 字母。 */
const ABBR = { claude: "CL", codex: "CX" };

/** 缩写：CLAUDE→CL、CODEX→CX，其它取去空格后前 2 字母。 */
export const abbr = (name) => {
  const key = String(name ?? "").trim().toLowerCase();
  if (ABBR[key]) return ABBR[key];
  const n = shortName(name).replace(/ /g, "");
  return n.slice(0, 2) || n;
};

/**
 * 窄行（Notch 9 行带 / Widget 细行）：左名称、右百分比，填充 0.75–0.65。
 * @param {object} o
 * @param {number} o.cols 列数
 * @param {number} [o.rows] 行数（Notch 9、细行 9–16）
 * @param {string} o.name 源名称
 * @param {object} o.win 窗口
 * @param {number} o.now Unix 秒
 * @param {boolean} [o.showWindow] 百分比前带窗口标签（both 模式）
 * @param {boolean} [o.showTime] 百分比左侧放熄灭的倒计时（MiniRow）
 */
export const lineGrid = ({ cols, rows = 9, name, win, now, showWindow = false, showTime = false }) => {
  const g = new Grid(cols, rows);
  const pct = usedNow(win, now);
  g.fill(fillFraction(pct));
  const y = Math.max(0, Math.floor((rows - GLYPH_HEIGHT) / 2));
  const label = showWindow ? `${(win?.label ?? "").toUpperCase()} ` : "";
  const right = `${label}${percentText(pct)}`;
  const rightX = cols - 2;
  let cursor = rightX - textWidth(right, 1);
  if (showTime) {
    const t = timeLeft(win, now, false);
    // 时间固定落在百分比左侧一列，宽度按 "0:00" 预留，避免数字跳动
    const slot = textWidth("0:00", 1) + 4;
    g.draw(t, cursor - slot, y, 1, DIM);
    cursor -= slot;
  }
  let nameText = shortName(name);
  if (2 + textWidth(nameText, 1) + 4 > cursor) nameText = abbr(name);
  if (2 + textWidth(nameText, 1) + 4 <= cursor) g.draw(nameText, 2, y, 1);
  g.draw(right, rightX - textWidth(right, 1), y, 1);
  return { grid: g, pct };
};

/**
 * Widget 面板标题缩写（LEDPanel.abbreviate）：CLAUDE→CL、CODEX→CX，
 * 其它长名保留首词前 2 字母 + 剩余部分（"GEMINI 2.5-PRO" → "GE 2.5-PRO"）。
 */
export const abbreviateTitle = (title) => {
  let out = String(title ?? "").replace("CLAUDE", "CL").replace("CODEX", "CX");
  const first = out.split(" ")[0] ?? "";
  if (first.length > 4) out = first.slice(0, 2) + out.slice(first.length);
  return out;
};

const panelRowsFor = (k) => 14 + 7 * k;
const panelColsFor = (k, label) =>
  Math.max(textWidth("100%", k) + 4, 2 + textWidth(label, 1) + 6 + textWidth("0:00", 1) + 2);
const panelDotFor = (width, height, k, label) =>
  Math.max(1, Math.min(height / panelRowsFor(k), width / panelColsFor(k, label)));

/** 同网格内多块面板共享的最大字号缩放（上游 LEDPanel.bestScale）。 */
export const bestPanelScale = (width, height, longestTitle = "", maxScale = 3) => {
  if (width <= 0 || height <= 0) return 1;
  for (let k = maxScale; k >= 2; k--) {
    if (panelDotFor(width, height, k, longestTitle) >= 1.9) return k;
  }
  return 1;
};

/**
 * Widget 面板（LEDPanel）：标题左上 · 右上熄灭倒计时 · 居中大百分比。
 * 网格行数 = 14 + 7k（有富余高度就填满）；支持共享 scale 与 longestTitle，保证同网格字号一致。
 */
export const panelGrid = ({ width, height, title, win, now, scale = null, longestTitle = null }) => {
  const pct = usedNow(win, now);
  const big = win ? percentText(pct) : "--";
  const time = win ? timeLeft(win, now, false) : "";
  const refTitle = longestTitle ?? title;
  const k = scale ?? bestPanelScale(width, height, refTitle);
  const dot = panelDotFor(width, height, k, refTitle);
  const rows = Math.max(panelRowsFor(k), Math.floor(height / dot));
  const cols = Math.max(10, Math.floor(width / dot));
  const g = new Grid(cols, rows);
  g.fill(fillFraction(pct));
  // 标题 + 时间放不下就缩写标题；时间只在放得下时画
  const fits = (label) => 2 + textWidth(label, 1) + 6 + textWidth(time, 1) + 2 <= cols;
  const label = fits(title) ? title : abbreviateTitle(title);
  if (2 + textWidth(label, 1) <= cols) g.draw(label, 2, 2, 1);
  if (time && fits(label)) g.draw(time, cols - 2 - textWidth(time, 1), 2, 1, DIM);
  const y = 12 + Math.max(0, Math.floor((rows - 2 - 12 - 7 * k) / 2));
  g.center(big, y, k);
  return { grid: g, dot, cols, rows, k, pct };
};

/**
 * 菜单栏 LED 条：10 个点排成 2 行 × 5 列，点径 2.6、间隙 0.9、y 起点 4，画布 17×14。
 * @param {number} lit 点亮点数
 * @param {string} [color] 点亮色；tray 会被宿主模板化，所以默认 currentColor
 */
export const barSvg = (lit, { color = "currentColor", off = 0.28, total = 10 } = {}) => {
  let body = "";
  for (let i = 0; i < total; i++) {
    const cx = (i % 5) * 3.5 + 1.3;
    const cy = 4 + Math.floor(i / 5) * 3.5 + 1.3;
    const on = i < lit;
    body += `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="1.3" fill="${on ? color : "#ffffff"}"${on ? "" : ` fill-opacity="${off}"`}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 17 14" width="17" height="14">${body}</svg>`;
};

/**
 * 12 点环：圆心 (8,9)、半径 6、点径 2.8，画布 16×18，起点 12 点钟顺时针。
 * 菜单栏 / 刘海 minimal / Control Center 都用它。
 */
export const ringSvg = (lit, { color = "currentColor", off = 0.3, total = 12 } = {}) => {
  let body = "";
  for (let i = 0; i < total; i++) {
    const a = -Math.PI / 2 + (i / total) * Math.PI * 2;
    const cx = 8 + Math.cos(a) * 6;
    const cy = 9 + Math.sin(a) * 6;
    const on = i < lit;
    body += `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="1.4" fill="${on ? color : "#ffffff"}"${on ? "" : ` fill-opacity="${off}"`}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 18" width="16" height="18">${body}</svg>`;
};

/** 点亮点数：round(pct/100 × total)，至少 1（tokenbar 的 VS Code 状态栏口径）。 */
/** 点亮点数：clamp 0–100 → ×total → round。上游没有「至少亮 1 点」的下限。 */
export const litCount = (pct, total) =>
  clamp(Math.round((clampPercent(pct ?? 0) / 100) * total), 0, total);
