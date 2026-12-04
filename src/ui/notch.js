// 刘海：compact（两翼徽章）/ minimal（12 点环）/ expanded（每源一块点阵行 + 行外倒计时）/ activity。
import { h, Box, Row, Column, Text, Led, Key, Spacer } from "./kit.js";
import { lineGrid, ringSvg, litCount, abbr } from "../led/surfaces.js";
import { gridSvg } from "../led/svg.js";
import { fillColor, ALPHA } from "../led/theme.js";
import { usedNow, percentText, countdown } from "../led/time.js";
import { t } from "../i18n.js";
import { topPercent } from "./tray.js";
import { visible, getState, lang, providerColor, theme, cycleWindow, setView, pickWindows } from "../store.js";

/**
 * 徽章：缩写色块（黑字）+ 百分比。compact 两翼每侧只放一个。
 * 颜色走 fillColor（上游 theme.fill），所以 ≥85% 会变红、levelColors 也生效；
 * 无窗口时百分比显示 "--"（上游 IslandTag L374），不是 0%。
 */
const tag = (provider, pct, look, marker) => {
  const color = pct === null ? providerColor(provider) : fillColor(providerColor(provider), pct, look);
  return Row(
    { tw: "items-center gap-[4px]" },
    Box(
      { radius: 3, paddingX: 3, paddingY: 1, background: providerColor(provider) },
      Text({ text: abbr(provider.name), fontSize: 10, fontWeight: 800, tw: "text-black font-mono" }),
    ),
    Text({ text: pct === null ? "--" : percentText(pct), fontSize: 13, fontWeight: 800, tw: "font-mono", textColor: color }),
    // long 模式下上游在 % 后加一个小号 "7D" 标记，标明这是长窗口
    marker ? Text({ text: marker, fontSize: 9, fontWeight: 700, tw: "font-mono text-[#ffffff8c]" }) : null,
  );
};

const compact = (list, now, windowMode, look) => {
  const first = list[0];
  if (!first) {
    return {
      leading: Led({ text: "TOKENBAR", dot: 1.1, color: "#ffffffcc" }),
      trailing: null,
    };
  }
  // compactWindow：both → 短窗，long → 长窗（上游 LiveUsageAttributes.swift:54 / NotchIsland.swift:281）
  const compactWindow = windowMode === "long" ? "long" : "short";
  const marker = windowMode === "long" ? "7D" : null;
  const pct = topPercent(first, now, compactWindow);
  const second = list[1];
  let trailing;
  if (second) {
    trailing = tag(second, topPercent(second, now, compactWindow), look, marker);
  } else if (windowMode === "both" && first.windows?.[1]) {
    const p2 = usedNow(first.windows[1], now);
    trailing = Row(
      { tw: "items-center gap-[3px]" },
      Text({ text: "7D", fontSize: 9, tw: "text-[#ffffff8c]" }),
      Text({ text: percentText(p2), fontSize: 13, fontWeight: 800, tw: "font-mono", textColor: fillColor(providerColor(first), p2, look) }),
    );
  } else {
    // 倒计时必须取 compactWindow 对应的那个窗口（long 模式是长窗），不能固定取 windows[0]
    const wins = first.windows ?? [];
    const win = compactWindow === "long" ? wins[1] ?? wins[0] : wins[0];
    trailing = Text({ text: countdown(win, now), fontSize: 12, fontWeight: 600, tw: "font-mono", textColor: "#ffffff" });
  }
  return { leading: tag(first, pct, look, marker), trailing };
};

const minimal = (list, now, windowMode, look) => {
  const top = list.reduce((best, p) => {
    const pct = topPercent(p, now, windowMode);
    return pct !== null && (best === null || pct > best.pct) ? { p, pct } : best;
  }, null);
  if (!top) return Led({ text: "-", dot: 1.4, color: "#ffffffcc" });
  // 上游：12 点环 + 环内缩写（CL / CX），颜色走 theme.fill，0% 时不亮任何点
  const color = fillColor(providerColor(top.p), top.pct, look);
  return Row(
    { tw: "items-center gap-[2px]" },
    h("Icon", { svg: ringSvg(litCount(top.pct, 12), { color }), fontSize: 16 }),
    Text({ text: abbr(top.p.name), fontSize: 9, fontWeight: 800, tw: "font-mono", textColor: color }),
  );
};

/**
 * 一行点阵带 + 行外等宽倒计时。
 * both 模式的第二行（7D）上游不画源名称（NotchIsland.swift:479 传 left: nil）。
 */
const line = (provider, win, now, dot, width, look, withName = true) => {
  const cols = Math.max(24, Math.floor(width / dot));
  const { grid, pct } = lineGrid({
    cols,
    rows: 9,
    name: withName ? provider.name : "",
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
      (wins.length ? wins : [null]).map((win, i) => line(provider, win, now, dot, width, look, i === 0)),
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
    compact: compact(list, now, state.windowMode, look),
    minimal: minimal(list, now, state.windowMode, look),
    expanded: expanded(list, now, look, language),
    ...(activity ? { activity } : {}),
  };
};

