// Grid → 内联 SVG。widget 用多色；tray 的 Icon svg 会被宿主模板化，所以另有 mono 模式。
// 点用「零长度线段 + round linecap」画：每点约 14 字节，比 <circle> 省 4–5 倍，
// 否则 large 小组件四个面板会把 2 MiB 的渲染树预算撑爆。
import { dotSize } from "./theme.js";
import { rgba } from "./paint.js";

const f = (n) => Number(n.toFixed(2));

/** 把点按颜色分组，每组一条 path。 */
const paths = (points, size, round) => {
  const groups = new Map();
  for (const [x, y, fill, alpha] of points) {
    const key = `${fill}|${alpha}`;
    const list = groups.get(key);
    if (list) list.push([x, y]);
    else groups.set(key, [[x, y]]);
  }
  let body = "";
  for (const [key, list] of groups) {
    const [fill, alpha] = key.split("|");
    if (round) {
      const d = list.map(([x, y]) => `M${f(x)} ${f(y)}h.01`).join("");
      body += `<path d="${d}" fill="none" stroke="${fill}" stroke-width="${f(size)}" stroke-linecap="round"${alpha === "1" ? "" : ` stroke-opacity="${alpha}"`}/>`;
    } else {
      const half = size / 2;
      body +=
        `<g fill="${fill}"${alpha === "1" ? "" : ` fill-opacity="${alpha}"`}>` +
        list.map(([x, y]) => `<rect x="${f(x - half)}" y="${f(y - half)}" width="${f(size)}" height="${f(size)}" rx="${f(size * 0.22)}"/>`).join("") +
        "</g>";
    }
  }
  return body;
};

/**
 * @param {import("./grid.js").Grid} grid
 * @param {object} o
 * @param {number} o.dot 点距
 * @param {string} [o.color] 填充 / 熄灭点基色（mono 模式忽略）
 * @param {string} [o.textColor]
 * @param {boolean} [o.mono] 单色（currentColor），给 tray / widget 的 Icon 用
 * @returns {string} 自包含 SVG
 */
export const gridSvg = (grid, { dot, color = "#ffffff", textColor = "#ffffff", field = 0.62, off = 0.1, dim = 0.72, round = true, mono = false }) => {
  const size = dotSize(dot, round);
  const fills = mono
    ? ["currentColor", "currentColor", "currentColor", "currentColor"]
    : [rgba(color, off), rgba(color, field), textColor, rgba(textColor, dim)];
  const alphas = ["1", "1", "1", "1"];
  const monoAlphas = ["0.28", "1", "1", "0.72"];
  const points = [];
  for (let y = 0; y < grid.rows; y++) {
    for (let x = 0; x < grid.cols; x++) {
      const v = grid.cells[y * grid.cols + x];
      points.push([x * dot + size / 2, y * dot + size / 2, fills[v], mono ? monoAlphas[v] : alphas[v]]);
    }
  }
  const w = f(grid.cols * dot);
  const h = f(grid.rows * dot);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${paths(points, size, round)}</svg>`;
};

/** 只画字形点的键面 SVG（按键用）。 */
export const keySvg = (grid, { dot = 1.8, color = "#ffffff", on = true } = {}) => {
  const size = dotSize(dot, true);
  const fill = on ? color : "#ffffff";
  const alpha = on ? "1" : "0.5";
  const points = [];
  for (let y = 0; y < grid.rows; y++) {
    for (let x = 0; x < grid.cols; x++) {
      if (grid.cells[y * grid.cols + x] === 0) continue;
      points.push([x * dot + size / 2, y * dot + size / 2, fill, alpha]);
    }
  }
  const w = f(grid.cols * dot);
  const h = f(grid.rows * dot);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${paths(points, size, true)}</svg>`;
};
