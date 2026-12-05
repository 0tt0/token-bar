// Grid → Canvas 2D 命令（circle / rect）。
import { clamp } from "es-toolkit/math";

// 宿主预算（实测）：每树 ≤8192 条命令、≤65536 个 path points；circle ≈12 点/个，rect ≈4 点/个，带圆角 rect ≈8 点/个。
// 所以圆点全部用 circle，辉光层改用无圆角 rect —— 亮区每点叠一个 1.9×点径的低 alpha 方块，
// 相邻块重叠成连续光带，近似 TokenBar 的 shadowBlur，同时把 path points 压回预算内。
import { FIELD, TEXT } from "./grid.js";
import { dotSize } from "./theme.js";

/** 整棵树的预算上限（实测值，见 docs/bar-limits.md）。 */
export const MAX_COMMANDS = 8192;
export const MAX_POINTS = 65536;

/** "#rrggbb" + 0..1 alpha → "#rrggbbaa"（宿主颜色解析支持 8 位 hex）。 */
export const rgba = (hex, alpha) => {
  const n = parseInt(hex.slice(1), 16);
  const a = Math.round(clamp(alpha, 0, 1) * 255).toString(16).padStart(2, "0");
  return `#${((n >> 16) & 255).toString(16).padStart(2, "0")}${((n >> 8) & 255).toString(16).padStart(2, "0")}${(n & 255).toString(16).padStart(2, "0")}${a}`;
};

/** 判断格点中心是否落在面板圆角矩形之外（跳过四角外的点实现每块面板独立圆角，不消耗额外 clip 命令）。 */
const outsideCorner = (x, y, cols, rows, radiusDots) => {
  if (radiusDots <= 0) return false;
  const cx = x + 0.5;
  const cy = y + 0.5;
  const dx = cx < radiusDots ? radiusDots - cx : cx > cols - radiusDots ? cx - (cols - radiusDots) : 0;
  const dy = cy < radiusDots ? radiusDots - cy : cy > rows - radiusDots ? cy - (rows - radiusDots) : 0;
  return dx > 0 && dy > 0 && dx * dx + dy * dy > radiusDots * radiusDots;
};

/**
 * 画一块点阵。
 * @param {import("./grid.js").Grid} grid
 * @param {object} o
 * @param {number} o.dot 点距
 * @param {string} o.color 填充 / 熄灭点的基色
 * @param {string} [o.textColor] 文字点颜色
 * @param {number} [o.field] 填充点透明度
 * @param {number} [o.off] 熄灭点透明度
 * @param {number} [o.dim] 次要文字点透明度
 * @param {number} [o.glow] 亮度 0–2；0 不叠辉光层
 * @param {boolean} [o.round] 圆点（默认）或方点
 * @param {"rect"|"circle"} [o.glowShape] 辉光块形状
 * @param {number} [o.cornerRadius] 面板独立圆角半径（单位：点距，上游为 2.5）
 * @returns {Array<object>} Canvas 命令
 */
export const paint = (grid, { left = 0, top = 0, dot, color, textColor = "#ffffff", field = 0.62, off = 0.1, dim = 0.72, glow = 1, round = true, glowShape = "rect", cornerRadius = 0 }) => {
  const size = dotSize(dot, round);
  const fills = [rgba(color, off), rgba(color, field), textColor, rgba(textColor, dim)];
  const glowSize = size * 1.9;
  const glowAlpha = 0.1 * glow;
  const out = [];
  for (let y = 0; y < grid.rows; y++) {
    for (let x = 0; x < grid.cols; x++) {
      if (outsideCorner(x, y, grid.cols, grid.rows, cornerRadius)) continue;
      const v = grid.cells[y * grid.cols + x];
      // 点左对齐格子（与 TokenBar 一致），整体右侧留 0.16×dot 的呼吸
      const cx = left + x * dot + size / 2;
      const cy = top + y * dot + size / 2;
      if (glow > 0 && (v === FIELD || v === TEXT)) {
        const glowColor = rgba(v === TEXT ? textColor : color, glowAlpha);
        if (glowShape === "circle") out.push({ op: "circle", x: cx, y: cy, radius: glowSize / 2, color: glowColor });
        else out.push({ op: "rect", rect: { x: cx - glowSize / 2, y: cy - glowSize / 2, width: glowSize, height: glowSize }, color: glowColor });
      }
      if (round) out.push({ op: "circle", x: cx, y: cy, radius: size / 2, color: fills[v] });
      else out.push({ op: "rect", rect: { x: cx - size / 2, y: cy - size / 2, width: size, height: size }, radius: size * 0.22, color: fills[v] });
    }
  }
  return out;
};

/** 估算一棵树的命令数与 path points，用于预算守卫与构建期断言。 */
export const budget = (commands) => {
  let points = 0;
  for (const c of commands) {
    if (c.op === "circle") points += 12;
    else if (c.op === "rect") points += c.radius ? 8 : 4;
    else if (c.op === "path") points += c.path.length;
  }
  return { commands: commands.length, points };
};

/** 是否在预算内。 */
export const withinBudget = (commands) => {
  const b = budget(commands);
  return b.commands <= MAX_COMMANDS && b.points <= MAX_POINTS;
};
