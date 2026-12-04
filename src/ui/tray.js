// 菜单栏：LED 条 + 百分比（默认）或 12 点环。
// 宿主把 tray.content / iconAnimation 的内联 SVG 模板化成单色，所以这里只表达形状，文字用系统字体。
import { barSvg, ringSvg, litCount, abbr } from "../led/surfaces.js";
import { usedNow } from "../led/time.js";
import { t } from "../i18n.js";
import { visible, getState, lang, cycleWindow, setView, refresh, setLook } from "../store.js";

const ICON_BYTES = 2048;
const MAX_WIDTH = 240;
const MIN_WIDTH = 16;
const TEXT_SIZE = 12;

/** 文本宽度估算（宿主不提供测量）：字符数 × 字号 × 0.62。 */
const textWidth = (text) => Math.ceil(String(text).length * TEXT_SIZE * 0.62);

/** 菜单栏 / 刘海用的「最紧窗口」百分比：both 模式按短窗取值（TokenBar 口径）。 */
export const topPercent = (provider, now, windowMode = "both") => {
  if (!provider || provider.balance || !provider.windows?.length) return null;
  const index = windowMode === "long" ? 1 : 0;
  const win = provider.windows[index] ?? provider.windows[0];
  return usedNow(win, now);
};

const percentLabel = (pct) => (pct === null ? "—" : `${Math.round(pct)}%`);

/** 一段「LED 条 + %」。 */
const cell = (provider, pct) => {
  const color = provider.color ?? "#ffffff";
  return [
    { type: "Icon", props: { svg: barSvg(litCount(pct ?? 0, 10, pct ? 1 : 0), { color }), fontSize: 14 } },
    { type: "Text", props: { text: percentLabel(pct), fontSize: TEXT_SIZE, fontWeight: 600 } },
  ];
};

/** tray.content：宽度必须按内容算，固定值会在位数变多时把字裁掉。 */
const contentRow = (items, withRing) => {
  const children = [];
  let width = 4;
  if (withRing) {
    const top = items.reduce((best, i) => (i.pct !== null && (best === null || i.pct > best.pct) ? i : best), null);
    children.push({ type: "Icon", props: { svg: ringSvg(litCount(top?.pct ?? 0, 12, top?.pct ? 1 : 0), { color: top?.provider.color ?? "#ffffff" }), fontSize: 16 } });
    width += 16 + 8;
  }
  for (const item of items) {
    const label = percentLabel(item.pct);
    const cellWidth = 17 + 3 + textWidth(label);
    if (width + cellWidth + 8 > MAX_WIDTH) break;
    children.push(...cell(item.provider, item.pct));
    width += cellWidth + 8;
  }
  if (!children.length) return null;
  return {
    type: "Row",
    props: { width: Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, width)), height: 22, alignItems: "center", gap: 3, paddingX: 2 },
    children,
  };
};

export const tray = () => {
  const state = getState();
  const language = lang();
  const now = Math.round(Date.now() / 1000);
  const items = visible()
    .filter((p) => p.status === "ok" && !p.balance)
    .map((provider) => ({ provider, pct: topPercent(provider, now, state.windowMode) }));

  const title =
    items.map((i) => `${abbr(i.provider.name)} ${percentLabel(i.pct)}`).join(" · ") || t("app.name", language);

  const out = { title };

  if (state.look.tray === "ring") {
    // 12 点环：静态首帧；≥85% 时播 8 帧呼吸动画（iconAnimation 优先于 content）
    const top = items.reduce((best, i) => (i.pct !== null && (best === null || i.pct > best.pct) ? i : best), null);
    const lit = litCount(top?.pct ?? 0, 12, top?.pct ? 1 : 0);
    const color = top?.provider.color ?? "#ffffff";
    const breathing = (top?.pct ?? 0) >= 85;
    const frames = breathing
      ? [0.55, 0.7, 0.85, 1, 1, 0.85, 0.7, 0.55].map((a) => ringSvg(lit, { color, off: 0.3 * a }))
      : [ringSvg(lit, { color })];
    const bytes = Math.max(...frames.map((f) => new TextEncoder().encode(f).length));
    if (bytes <= ICON_BYTES) {
      out.iconAnimation = { frames, intervalMS: breathing ? 240 : 0 };
      out.iconTemplate = true;
    }
  } else {
    const content = contentRow(items, state.look.tray === "both");
    if (content) out.content = content;
  }

  out.menu = [
    { id: "refresh", label: t("device.refresh", language), onClick: () => void refresh() },
    { id: "window", label: t("look.window", language), onClick: cycleWindow },
    { separator: true, id: "sep" },
    {
      id: "tray-style",
      label: t("look.tray", language),
      items: [
        { id: "bar", label: t("look.trayBar", language), checked: state.look.tray === "bar", onClick: () => setLook({ tray: "bar" }) },
        { id: "ring", label: t("look.trayRing", language), checked: state.look.tray === "ring", onClick: () => setLook({ tray: "ring" }) },
        { id: "both", label: t("look.trayBoth", language), checked: state.look.tray === "both", onClick: () => setLook({ tray: "both" }) },
      ],
    },
    { id: "settings", label: t("device.settings", language), onClick: () => setView("settings") },
  ];

  return out;
};
