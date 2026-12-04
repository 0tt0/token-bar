// 根图标与单色 mark。build.mjs 也要 import，所以这里不能用任何宿主 API。
// 图标复刻 tokenbar 的 app icon：深色圆角方 + 紫→青渐变点阵环 + 中间的斜点线与两个 2×2 点块。

const RING = 24;
const f = (n) => n.toFixed(2);

const ringPoints = (r, cx, cy, n = RING) =>
  Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => {
  const [x, y] = [hex(a), hex(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("")}`;
};

const dots = (list, r, fill, opacity = 1) =>
  list.map(([x, y]) => `<circle cx="${f(x)}" cy="${f(y)}" r="${r}" fill="${fill}" fill-opacity="${opacity}"/>`).join("");

/** 2×2 点块，中心 (cx, cy)。 */
const block = (cx, cy, gap, r) => [
  [cx - gap, cy - gap], [cx + gap, cy - gap],
  [cx - gap, cy + gap], [cx + gap, cy + gap],
].map(([x, y]) => `<circle cx="${f(x)}" cy="${f(y)}" r="${r}" fill="#ffffff"/>`).join("");

const ICON_SVG = (() => {
  const lit = 15;
  const ring = ringPoints(7.2, 12, 12)
    .map(([x, y], i) => {
      const on = i < lit;
      const color = mix("#9e5cff", "#33d9f2", Math.min(1, i / (lit - 1)));
      return `<circle cx="${f(x)}" cy="${f(y)}" r="0.9" fill="${on ? color : "#ffffff"}" fill-opacity="${on ? 1 : 0.16}"/>`;
    })
    .join("");
  const slash = [0, 1, 2, 3, 4].map((i) => [8.4 + i * 1.8, 15.2 - i * 1.6]);
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">' +
    '<rect x="1" y="1" width="22" height="22" rx="5.5" fill="#0d0d12"/>' +
    ring +
    dots(slash, 0.62, "#ffffff") +
    block(9.4, 9.8, 0.75, 0.62) +
    block(14.6, 14.2, 0.75, 0.62) +
    "</svg>"
  );
})();

/** 单色 12 点环（currentColor），给 tray / widget 的 Icon svg 用；≤2048 字节。 */
const MARK_SVG = (() => {
  const ring = ringPoints(6, 8, 9, 12)
    .map(([x, y]) => `<circle cx="${f(x)}" cy="${f(y)}" r="1.3" fill="currentColor"/>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 18" width="16" height="18">${ring}</svg>`;
})();

export const ICON = `data:image/svg+xml,${encodeURIComponent(ICON_SVG)}`;
export const MARK = MARK_SVG;
