// 系统小组件：small（1 满格 / 2 上下均分 / 3-4 hero+细行）/ medium（1×1 / 2×1 / 2×2）/ large（header + 1×1 / 1×2 / 2×2）。
// 宿主小组件不支持 Canvas / tw / 回调，所以点阵一律走 Image + data URI 的多色 SVG。
import { bestPanelScale, panelGrid, lineGrid, shortName, abbr } from "../led/surfaces.js";
import { gridSvg, keySvg } from "../led/svg.js";
import { keyGrid } from "../led/page.js";
import { textWidth } from "../led/glyphs.js";
import { fillColor, ALPHA } from "../led/theme.js";
import { platform } from "../host.js";
import { activeProviders, getState, nowSeconds, providerColor, theme } from "../store.js";

const SIZES = {
  // 配合宿主全幅根背景提升（并在旧版宿主上保持贴边满铺），四边留出约 12pt 呼吸感黑边
  darwin: { small: [164, 164], medium: [346, 164], large: [346, 346] },
  windows: { small: [300, 180], medium: [180, 180], large: [300, 360] },
  linux: { small: [180, 180], medium: [300, 180], large: [300, 360] },
};

const CARD_BG = "#000000";
const PANEL_BG = "#070709";
const PANEL_RADIUS = 10;
const SLIM_RADIUS = 6;

const isMac = () => platform() === "darwin";
const cardPadding = () => (isMac() ? 13 : 10);
const cardRadius = () => (isMac() ? 0 : 16);

const sizeOf = (family) => (SIZES[platform()] ?? SIZES.linux)[family];

const image = (svg, width, height, radius = 0) => ({
  type: "Image",
  props: {
    src: `data:image/svg+xml,${encodeURIComponent(svg)}`,
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, Math.round(height)),
    ...(radius > 0 ? { radius } : {}),
  },
});

/** Widget 面板（LEDPanel）：标题 + 右上熄灭倒计时 + 居中大百分比；输出严格对齐目标 width×height。 */
const panel = (entry, width, height, look, now, opts = {}) => {
  const { grid, dot, pct } = panelGrid({
    width,
    height,
    title: entry.title,
    win: entry.win,
    now,
    scale: opts.scale ?? null,
    longestTitle: opts.longestTitle ?? null,
  });
  const color = fillColor(providerColor(entry.provider), pct, look);
  return image(
    gridSvg(grid, { dot, color, textColor: look.text, field: 0.62, off: 0.1, dim: 0.72, round: look.round, bg: PANEL_BG }),
    width,
    height,
    PANEL_RADIUS,
  );
};

/** 细行（SlimRow）：左名称、右百分比；宽度严格对齐目标 width，与上方 hero 面板左右齐平。 */
const slim = (entry, width, height, look, now) => {
  const dot = Math.max(1, Math.min(height / 9, 2.4));
  const cols = Math.max(20, Math.floor(width / dot));
  const { grid, pct } = lineGrid({
    cols,
    rows: 9,
    name: entry.title,
    win: entry.win,
    now,
    showWindow: false,
    showTime: false,
  });
  const color = fillColor(providerColor(entry.provider), pct, look);
  return image(
    gridSvg(grid, { dot, color, textColor: look.text, ...ALPHA.slim, round: look.round, bg: PANEL_BG }),
    width,
    height,
    SLIM_RADIUS,
  );
};

/**
 * 条目：标题规则照上游 WidgetItems.make（LEDPanel.swift:107-127）：
 *   多源 + both      → `CL 5H`（缩写 + 窗口标签）
 *   多源 + 非 both   → `CLAUDE`（只有源名）
 *   单源 + both      → `CL 5H`
 *   单源 + 非 both   → `CL 5H`（桌面小组件保留缩写前缀以区分来源）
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
      out.push({ provider, win: null, title: shortName(provider.name) });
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

/** 找出一组条目里的最长点阵标题（用于同网格面板统一缩放，对齐上游 WidgetViews.swift:63-64）。 */
const longestTitleOf = (list) =>
  list.reduce((best, item) => (textWidth(item.title, 1) > textWidth(best, 1) ? item.title : best), "");

/**
 * 面板网格：按条目数动态计算行数均分可用区域，避免 1–2 条时底部留半截空白；
 * 同一网格内所有面板共享最合适的字号缩放倍数。
 */
const panelRows = (items, innerW, innerH, look, now, { columns, gap }) => {
  const shown = items.slice(0, 4);
  const rowsCount = Math.max(1, Math.ceil(shown.length / columns));
  const cellW = Math.floor((innerW - gap * (columns - 1)) / columns);
  const cellH = Math.floor((innerH - gap * (rowsCount - 1)) / rowsCount);
  const longestTitle = longestTitleOf(shown);
  const scale = bestPanelScale(cellW, cellH, longestTitle);
  const cells = shown.map((entry) => panel(entry, cellW, cellH, look, now, { scale, longestTitle }));
  const rows = [];
  for (let i = 0; i < cells.length; i += columns) {
    const slice = cells.slice(i, i + columns);
    // 不足一行的列用透明占位补齐，保持网格左对齐（对齐上游 WidgetViews.swift:77）
    while (slice.length < columns) {
      slice.push({ type: "Box", props: { width: cellW, height: cellH }, children: [] });
    }
    rows.push({
      type: "Row",
      props: { gap, alignItems: "center" },
      children: slice,
    });
  }
  return rows;
};

/** 相对时间（上游 large header 的 Text(updatedAt, style: .relative)）。 */
const relativeTime = (now) => {
  const diff = Math.max(0, nowSeconds() - now);
  if (diff < 60) return "now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
};

const cardProps = (width, height, gap) => {
  const radius = cardRadius();
  return {
    padding: cardPadding(),
    gap,
    alignItems: "center",
    width,
    height,
    background: CARD_BG,
    ...(radius > 0 ? { radius } : {}),
  };
};

const empty = (width, height) => ({
  type: "Column",
  props: cardProps(width, height, 4),
  children: [{ type: "Text", props: { text: "NO DATA", fontSize: 11, fontWeight: 600, color: "#ffffff80" } }],
});

/**
 * @param {Array<"small"|"medium"|"large">} [families] 宿主请求的尺寸；不给就全出
 */
export const widget = (families) => {
  const state = getState();
  const now = nowSeconds();
  const list = activeProviders();
  const look = { ...theme(), windowMode: state.windowMode };
  const items = entries(list, state.windowMode);
  const want = families?.length ? families : ["small", "medium", "large"];
  const pad = cardPadding();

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
    const innerW = sw - pad * 2;
    const innerH = sh - pad * 2;
    let children;
    let gap = 4;
    if (items.length === 1) {
      // 单条撑满整块正方形
      children = [panel(items[0], innerW, innerH, look, now)];
    } else if (items.length === 2) {
      // 两条上下均分两块等高面板（对齐上游 docs/widgets.png）
      gap = 5;
      children = panelRows(items, innerW, innerH, look, now, { columns: 1, gap });
    } else {
      // 3–4 条：1 块 hero 面板 + 2–3 条细行，按上游 WidgetViews.swift 公式填满高度
      const rest = items.slice(1, 4);
      const slimH = Math.min(24, Math.floor((innerH * 0.44 - gap * rest.length) / rest.length));
      const heroH = Math.max(40, innerH - (slimH + gap) * rest.length);
      children = [
        panel(items[0], innerW, heroH, look, now),
        ...rest.map((entry) => slim(entry, innerW, slimH, look, now)),
      ];
    }
    out.small = {
      type: "Column",
      props: cardProps(sw, sh, gap),
      children,
    };
  }
  if (want.includes("medium")) {
    const innerW = mw - pad * 2;
    const innerH = mh - pad * 2;
    const gap = 5;
    out.medium = {
      type: "Column",
      props: cardProps(mw, mh, gap),
      children: panelRows(items, innerW, innerH, look, now, {
        columns: items.length === 1 ? 1 : 2,
        gap,
      }),
    };
  }
  if (want.includes("large")) {
    const innerW = lw - pad * 2;
    const gap = 6;
    const headerH = Math.ceil(7 * 2.2);
    const bodyH = lh - pad * 2 - headerH - gap;
    out.large = {
      type: "Column",
      props: cardProps(lw, lh, gap),
      children: [
        {
          type: "Row",
          props: { gap: 6, alignItems: "center", width: innerW },
          children: [
            image(keySvg(keyGrid("TOKENBAR"), { dot: 2.2, color: "#ffffffe6" }), textWidth("TOKENBAR") * 2.2, headerH),
            { type: "Spacer", props: {} },
            { type: "Text", props: { text: relativeTime(now), fontSize: 11, fontWeight: 600, color: "#ffffff73" } },
          ],
        },
        ...panelRows(items, innerW, bodyH, look, now, {
          columns: items.length > 2 ? 2 : 1,
          gap,
        }),
      ],
    };
  }
  return out;
};
