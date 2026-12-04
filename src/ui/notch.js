// 刘海：compact（两翼徽章）/ minimal（12 点环）/ expanded（每源一块点阵行 + 行外倒计时）/ activity。
import { h, Box, Row, Column, Text, Led, Key, Spacer } from "./kit.js";
import { lineGrid, ringSvg, litCount, abbr } from "../led/surfaces.js";
import { gridSvg } from "../led/svg.js";
import { fillColor, ALPHA } from "../led/theme.js";
import { usedNow, percentText, countdown } from "../led/time.js";
import { t } from "../i18n.js";
import { topPercent } from "./tray.js";
import { visible, getState, lang, providerColor, theme, cycleWindow, setView, pickWindows } from "../store.js";

/** 徽章：缩写色块（黑字）+ 百分比。compact 两翼每侧只放一个。 */
const tag = (provider, pct) =>
  Row(
    { tw: "items-center gap-[4px]" },
    Box(
      { radius: 3, paddingX: 3, paddingY: 1, background: providerColor(provider) },
      Text({ text: abbr(provider.name), fontSize: 10, fontWeight: 800, tw: "text-black font-mono" }),
    ),
    Text({ text: percentText(pct), fontSize: 13, fontWeight: 800, tw: "font-mono", textColor: providerColor(provider) }),
  );

const compact = (list, now, windowMode) => {
  const first = list[0];
  if (!first) {
    return {
      leading: Led({ text: "TOKENBAR", dot: 1.1, color: "#ffffffcc" }),
      trailing: null,
    };
  }
  const pct = topPercent(first, now, windowMode) ?? 0;
  const second = list[1];
  let trailing;
  if (second) trailing = tag(second, topPercent(second, now, windowMode) ?? 0);
  else if (windowMode === "both" && first.windows[1]) {
    trailing = Row(
      { tw: "items-center gap-[3px]" },
      Text({ text: first.windows[1].label.toUpperCase(), fontSize: 9, tw: "text-[#ffffff8c]" }),
      Text({ text: percentText(usedNow(first.windows[1], now)), fontSize: 13, fontWeight: 800, tw: "font-mono", textColor: providerColor(first) }),
    );
  } else {
    trailing = Text({ text: countdown(first.windows[0], now) || "—", fontSize: 12, fontWeight: 600, tw: "font-mono", textColor: "#ffffff" });
  }
  return { leading: tag(first, pct), trailing };
};

const minimal = (list, now, windowMode) => {
  const top = list.reduce((best, p) => {
    const pct = topPercent(p, now, windowMode);
    return pct !== null && (best === null || pct > best.pct) ? { p, pct } : best;
  }, null);
  if (!top) return Led({ text: "TB", dot: 1.4, color: "#ffffffcc" });
  return h("Icon", { svg: ringSvg(litCount(top.pct, 12, 1), { color: providerColor(top.p) }), fontSize: 16 });
};

/** 一行点阵带 + 行外等宽倒计时。 */
const line = (provider, win, now, dot, width, look) => {
  const cols = Math.max(24, Math.floor(width / dot));
  const { grid, pct } = lineGrid({
    cols,
    rows: 9,
    name: provider.name,
    win,
    now,
    showWindow: look.windowMode === "both",
  });
  const color = fillColor(providerColor(provider), pct, look);
  // 点阵行用 Image + data URI：notch 展开态会同时画 6 行，Canvas 的 path points 预算不够
  const svg = gridSvg(grid, { dot, color, textColor: look.text, ...ALPHA.line, round: look.round });
  const time = countdown(win, now);
  return Row(
    { tw: "items-center gap-[8px]", fillWidth: true },
    h("Image", {
      key: `line-${provider.id}-${win?.id ?? "none"}`,
      src: `data:image/svg+xml,${encodeURIComponent(svg)}`,
      width: Math.round(cols * dot),
      height: Math.round(9 * dot),
    }),
    Text({ text: time, fontSize: 11, fontWeight: 600, tw: "font-mono text-[#ffffffcc]", singleLine: true, shrink: 0 }),
  );
};

const expanded = (list, now, look, language) => {
  const shown = list.slice(0, 3);
  const windowsPer = look.windowMode === "both" ? 2 : 1;
  const dot = shown.length > 1 && windowsPer > 1 ? 1.6 : 1.9;
  const width = 330;
  const blocks = shown.map((provider) => {
    const wins = pickWindows(provider).filter(Boolean);
    if (provider.balance) {
      return Column(
        { tw: "gap-[2px]", fillWidth: true },
        line(provider, null, now, dot, width, look),
        Text({ text: provider.balance.text, fontSize: 11, tw: "font-mono text-[#ffffffcc]" }),
      );
    }
    return Column(
      { tw: "gap-[3px]", fillWidth: true },
      (wins.length ? wins : [null]).map((win) => line(provider, win, now, dot, width, look)),
    );
  });

  return Column(
    { padding: 14, gap: 8, fillWidth: true },
    Row(
      { tw: "items-center gap-[8px]", fillWidth: true },
      Led({ text: "TOKENBAR", dot: 1.25, color: "#ffffff" }),
      Spacer({ grow: 1 }),
      Key({ text: { short: "5H", long: "7D", both: "5H 7D" }[look.windowMode] ?? "5H 7D", onClick: cycleWindow }),
      Key({ text: "SET", onClick: () => setView("settings") }),
    ),
    Column({ tw: "gap-[8px]", fillWidth: true }, blocks),
  );
};

export const notch = () => {
  const state = getState();
  const now = Math.round(Date.now() / 1000);
  const language = lang();
  const list = visible().filter((p) => p.status === "ok");
  const look = { ...theme(), windowMode: state.windowMode, round: state.look.round };

  // 临近耗尽或已达阈值时短暂把看板带到刘海前
  const urgent = list.find((p) => (topPercent(p, now, state.windowMode) ?? 0) >= 85);
  const activity = urgent
    ? { id: `urgent-${urgent.id}-${Math.floor(now / 300)}`, expiresAt: (now + 60) * 1000 }
    : undefined;

  return {
    compact: compact(list, now, state.windowMode),
    minimal: minimal(list, now, state.windowMode),
    expanded: expanded(list, now, look, language),
    ...(activity ? { activity } : {}),
  };
};

