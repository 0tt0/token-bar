// 根图标。build.mjs 也要 import，所以这里不能用任何宿主 API。
// 无底板纯点阵标（currentColor 透明底）：浅色/深色主窗口、刘海、菜单栏、Finder 与各平台窗口图标全场景自动反色适配。

const XS = [11, 25, 39, 53];
const ROWS = [
  { y: 24, lit: 3 },
  { y: 40, lit: 1 },
];

const ICON_SVG = (() => {
  const dots = [];
  for (const row of ROWS) {
    XS.forEach((x, i) => {
      const dim = i >= row.lit ? ' fill-opacity="0.24"' : "";
      dots.push(`<circle cx="${x}" cy="${row.y}" r="5.5"${dim}/>`);
    });
  }
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="currentColor">' +
    dots.join("") +
    "</svg>"
  );
})();

export const ICON = `data:image/svg+xml,${encodeURIComponent(ICON_SVG)}`;
