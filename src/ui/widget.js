// 系统小组件：small（hero 面板 + 细行）/ medium（2×2 面板）/ large（header + 2×2）。
// 宿主小组件不支持 Canvas / tw / 回调，所以点阵一律走 Image + data URI 的多色 SVG。
import { panelGrid, lineGrid, shortName, abbr } from "../led/surfaces.js";
import { gridSvg, keySvg } from "../led/svg.js";
import { keyGrid } from "../led/page.js";
import { textWidth } from "../led/glyphs.js";
import { fillColor, ALPHA } from "../led/theme.js";
import { platform } from "../host.js";
import { visible, getState, providerColor, theme, pickWindows } from "../store.js";

const SIZES = {
  darwin: { small: [158, 158], medium: [338, 158], large: [338, 354] },
  windows: { small: [300, 180], medium: [180, 180], large: [300, 360] },
  linux: { small: [180, 180], medium: [300, 180], large: [300, 360] },
};

const sizeOf = (family) => (SIZES[platform()] ?? SIZES.linux)[family];

const image = (svg, width, height) => ({
  type: "Image",
  props: { src: `data:image/svg+xml,${encodeURIComponent(svg)}`, width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) },
});

/** Widget 面板（LEDPanel）：标题 + 右上熄灭倒计时 + 居中大百分比。 */
const panel = (entry, width, height, look, now) => {
  const { grid, dot, cols, rows, pct } = panelGrid({ width, height, title: entry.title, win: entry.win, now });
  const color = fillColor(providerColor(entry.provider), pct, look);
  return image(gridSvg(grid, { dot, color, textColor: look.text, field: 0.62, off: 0.1, dim: 0.72, round: look.round }), cols * dot, rows * dot);
};

/** 细行（SlimRow）：左名称、右百分比，百分比左侧带熄灭的倒计时。 */
const slim = (entry, width, height, look, now) => {
  const dot = Math.max(1, Math.min(height / 9, 2.4));
  const cols = Math.max(20, Math.floor(width / dot));
  const { grid, pct } = lineGrid({
    cols,
    rows: 9,
    name: entry.provider.name,
    win: entry.win,
    now,
    showWindow: look.windowMode === "both",
    // TokenBar 的 SlimRow 细行不显示时间（Mini 浮窗的 MiniRow 才显示）
    showTime: false,
  });
  const color = fillColor(providerColor(entry.provider), pct, look);
  return image(gridSvg(grid, { dot, color, textColor: look.text, ...ALPHA.slim, round: look.round }), cols * dot, 9 * dot);
};

/**
 * 条目：标题规则照上游 WidgetItems.make（LEDPanel.swift:107-127）：
 *   多源 + both      → `CL 5H`（缩写 + 窗口标签）
 *   多源 + 非 both   → `CLAUDE`（只有源名）
 *   单源 + both      → `CL 5H`
 *   单源 + 非 both   → `5H`（只有窗口标签）
 * both 模式取**全部**窗口（上游 `ws.map { $0 }`），不是前 2 个。
 */
const entries = (list, windowMode) => {
  const out = [];
  const multi = list.length > 1;
  for (const provider of list) {
    const all = provider.balance ? [] : (provider.windows ?? []);
    const wins =
      windowMode === "both"
        ? all
        : [windowMode === "long" ? all[1] ?? all[0] : all[0]].filter(Boolean);
    if (!wins.length) {
      out.push({ provider, win: null, title: multi ? shortName(provider.name) : shortName(provider.name) });
      continue;
    }
    for (const win of wins) {
      const label = win.label.toUpperCase();
      const title = multi && windowMode !== "both" ? shortName(provider.name) : `${abbr(provider.name)} ${label}`;
      out.push({ provider, win, title });
    }
  }
  return out;
};

const grid2x2 = (items, cellWidth, cellHeight, look, now, columns = 2) => {
  const cells = items.slice(0, 4).map((entry) => panel(entry, cellWidth, cellHeight, look, now));
  const rows = [];
  for (let i = 0; i < cells.length; i += columns) {
    rows.push({
      type: "Row",
      props: { gap: 5, alignItems: "center" },
      children: cells.slice(i, i + columns),
    });
  }
  return rows;
};

/** 相对时间（上游 large header 的 Text(updatedAt, style: .relative)）。 */
const relativeTime = (now) => {
  const diff = Math.max(0, Math.round(Date.now() / 1000) - now);
  if (diff < 60) return "now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
};

const empty = (width, height) => ({
  type: "Column",
  props: { padding: 8, gap: 4, alignItems: "center", width, height },
  children: [{ type: "Text", props: { text: "NO DATA", fontSize: 11, fontWeight: 600, color: "#ffffff80" } }],
});

/**
 * @param {Array<"small"|"medium"|"large">} [families] 宿主请求的尺寸；不给就全出
 */
export const widget = (families) => {
  const state = getState();
  const now = Math.round(Date.now() / 1000);
  const list = visible().filter((p) => p.status === "ok");
  const look = { ...theme(), windowMode: state.windowMode };
  const items = entries(list, state.windowMode);
  const want = families?.length ? families : ["small", "medium", "large"];

  const [sw, sh] = sizeOf("small");
  const [mw, mh] = sizeOf("medium");
  const [lw, lh] = sizeOf("large");

  if (!items.length) {
    const out = {};
    if (want.includes("small")) out.small = empty(sw, sh);
    if (want.includes("medium")) out.medium = empty(mw, mh);
    if (want.includes("large")) out.large = empty(lw, lh);
    return out;
  }

  const out = {};
  if (want.includes("small")) {
    out.small = {
      type: "Column",
      props: { padding: 8, gap: 4, alignItems: "center", width: sw, height: sh },
      children: [
        panel(items[0], sw - 16, Math.round(sh * 0.58), look, now),
        ...items.slice(1, 4).map((entry) => slim(entry, sw - 16, 18, look, now)),
      ],
    };
  }
  if (want.includes("medium")) {
    out.medium = {
      type: "Column",
      props: { padding: 8, gap: 5, alignItems: "center", width: mw, height: mh },
      // 上游：medium 单条时 1 列整宽（cols 80），多条才 2×2（cols 44）
      children: grid2x2(
        items,
        items.length === 1 ? mw - 16 : Math.floor((mw - 21) / 2),
        Math.floor((mh - 21) / 2),
        look,
        now,
        items.length === 1 ? 1 : 2,
      ),
    };
  }
  if (want.includes("large")) {
    out.large = {
      type: "Column",
      props: { padding: 8, gap: 6, alignItems: "center", width: lw, height: lh },
      children: [
        {
          type: "Row",
          props: { gap: 6, alignItems: "center", width: lw - 16 },
          children: [
            image(keySvg(keyGrid("TOKENBAR"), { dot: 2.2, color: "#ffffffcc" }), textWidth("TOKENBAR") * 2.2, 7 * 2.2),
            { type: "Spacer", props: {} },
            { type: "Text", props: { text: relativeTime(now), fontSize: 11, fontWeight: 600, color: "#ffffff73" } },
          ],
        },
        // 上游：large ≤2 条时 1 列整宽，>2 条才 2 列
        ...grid2x2(
          items,
          items.length > 2 ? Math.floor((lw - 21) / 2) : lw - 16,
          Math.floor((lh - 60) / 2),
          look,
          now,
          items.length > 2 ? 2 : 1,
        ),
      ],
    };
  }
  return out;
};
