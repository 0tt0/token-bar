// 根图标。build.mjs 也要 import，所以这里不能用任何宿主 API。
// 极简纯黑白 LED 点阵标：单层纯白圆角底 + 4×2 黑白圆点进度阵（呼应双窗口与菜单栏点阵条）。

const XS = [16.5, 26.8, 37.2, 47.5];
const ROWS = [
  { y: 24.5, lit: 3 },
  { y: 39.5, lit: 1 },
];

const ICON_SVG = (() => {
  const dots = [];
  for (const row of ROWS) {
    XS.forEach((x, i) => {
      const dim = i >= row.lit ? ' fill-opacity="0.16"' : "";
      dots.push(`<circle cx="${x}" cy="${row.y}" r="4" fill="#0a0a0a"${dim}/>`);
    });
  }
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">' +
    '<rect x="1" y="1" width="62" height="62" rx="15" fill="#ffffff" stroke="#000000" stroke-opacity="0.14" stroke-width="1.2"/>' +
    dots.join("") +
    "</svg>"
  );
})();

export const ICON = `data:image/svg+xml,${encodeURIComponent(ICON_SVG)}`;
