// Grid → 内联 SVG。widget 用多色；tray 的 Icon svg 会被宿主模板化，所以另有 mono 模式。
// 点用「零长度线段 + round linecap」画。为了让每点尽量短（小组件有 512 KiB 的 catalog 预算，
// 逐点 15 字节的三档合计 646 KiB 会让宿主报 "Update failed"），坐标一律用整数：
// 点距与点径都取整、且点径取偶数 → 圆心落在整数上，形如 `M365 177h1`（10 字节）而不是
// `M1.89 1.89h.01`（15 字节）。
import { dotSize } from "./theme.js";
import { rgba } from "./paint.js";

const f = (n) => Number(n.toFixed(2));

/**
 * 整数点阵参数：点距取整（<Image> 会把 SVG 缩放回目标尺寸，所以整体等比、视觉不变），
 * 点径保持 0.84 / 0.78 的比例，**不加半格偏移** —— 圆心落在整数上，
 * 于是每个点只需 `M365 177h1`（10 字节），而不是 `M1.89 1.89h.01`（15 字节）。
 * viewBox 向负方向让出半个点径，避免第一个点被裁掉。
 */
const intGeometry = (dot, round) => {
  const pitch = Math.max(1, Math.round(dot));
  const size = dotSize(pitch, round);
  return { pitch, size, half: size / 2 };
};

/** 把点按颜色分组，每组一条 path。 */
const paths = (points, size, round, pitch) => {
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
      const d = list.map(([x, y]) => `M${x} ${y}h.01`).join("");
      body += `<path d="${d}" fill="none" stroke="${fill}" stroke-width="${size}" stroke-linecap="round"${alpha === "1" ? "" : ` stroke-opacity="${alpha}"`}/>`;
    } else {
      const half = size / 2;
      body +=
        `<g fill="${fill}"${alpha === "1" ? "" : ` fill-opacity="${alpha}"`}>` +
        list.map(([x, y]) => `<rect x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}" rx="${Math.round(size * 0.22)}"/>`).join("") +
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
 * @param {string|null} [o.bg] 可选深色底板（确保浅色卡片 / Adaptive Card 上点阵清晰可读）
 * @returns {string} 自包含 SVG
 */
export const gridSvg = (grid, { dot, color = "#ffffff", textColor = "#ffffff", field = 0.62, off = 0.1, dim = 0.72, round = true, mono = false, bg = null }) => {
  const { pitch, size, half } = intGeometry(dot, round);
  const fills = mono
    ? ["currentColor", "currentColor", "currentColor", "currentColor"]
    : [rgba(color, off), rgba(color, field), textColor, rgba(textColor, dim)];
  const alphas = ["1", "1", "1", "1"];
  const monoAlphas = ["0.28", "1", "1", "0.72"];
  const points = [];
  for (let y = 0; y < grid.rows; y++) {
    for (let x = 0; x < grid.cols; x++) {
      const v = grid.cells[y * grid.cols + x];
      points.push([x * pitch, y * pitch, fills[v], mono ? monoAlphas[v] : alphas[v]]);
    }
  }
  const w = f((grid.cols - 1) * pitch + size);
  const h = f((grid.rows - 1) * pitch + size);
  const vb = `${-half} ${-half} ${w} ${h}`;
  const backdrop = bg ? `<rect x="${-half}" y="${-half}" width="${w}" height="${h}" fill="${bg}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${w}" height="${h}">${backdrop}${paths(points, size, round, pitch)}</svg>`;
};

/** 只画字形点的键面 SVG（按键用）。 */
export const keySvg = (grid, { dot = 1.8, color = "#ffffff", on = true } = {}) => {
  const { pitch, size, half } = intGeometry(dot, true);
  const fill = on ? color : "#ffffff";
  const alpha = on ? "1" : "0.5";
  const points = [];
  for (let y = 0; y < grid.rows; y++) {
    for (let x = 0; x < grid.cols; x++) {
      if (grid.cells[y * grid.cols + x] === 0) continue;
      points.push([x * pitch, y * pitch, fill, alpha]);
    }
  }
  const w = f((grid.cols - 1) * pitch + size);
  const h = f((grid.rows - 1) * pitch + size);
  const vb = `${-half} ${-half} ${w} ${h}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${w}" height="${h}">${paths(points, size, true, pitch)}</svg>`;
};
