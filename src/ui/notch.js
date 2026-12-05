// 刘海：compact（适配 36×32 翼槽的双行居中徽章）/ minimal（22×22 多色 12 点环+中心缩写）/ expanded（416px 净宽点阵行+等宽倒计时）/ activity。
import { h, Box, Row, Column, Text, Led, Key, Spacer } from "./kit.js";
import { lineGrid, litCount, abbr } from "../led/surfaces.js";
import { keyGrid } from "../led/page.js";
import { gridSvg } from "../led/svg.js";
import { fillColor, ALPHA } from "../led/theme.js";
import { usedNow, percentText, countdown, timeLeft } from "../led/time.js";

import { topPercent } from "./tray.js";
import { activeProviders, cycleWindow, getState, nowSeconds, pickWindows, providerColor, theme } from "../store.js";

// 宿主刘海几何常数（Metrix.Bar notch_preview.go）：
// compact 每翼净宽 36px × 高 32px；minimal 圆形气泡 26×26px；
// expanded 总宽 460px 扣除宿主自带 Padding(8,22,16,22) 后净宽 416px。
const WING_WIDTH = 36;
const EXPANDED_INNER = 416;
const TIMER_WIDTH = 60;
const LINE_GAP = 10;
const LINE_WIDTH = EXPANDED_INNER - LINE_GAP - TIMER_WIDTH;

/**
 * Compact 翼槽徽章（固定 36px 宽，双行居中堆叠）：
 * 即使显示 100% 或带 7D 标记也完全落在 36×32 翼内，零裁切、数字位数变化时不抖动。
 */
const wingTag = (label, value, color) =>
  Column(
    { width: WING_WIDTH, tw: "items-center justify-center gap-[1px]" },
    Text({ text: label, fontSize: 8, fontWeight: 700, tw: "font-mono text-center", textColor: "#ffffffa6", singleLine: true }),
    Text({ text: value, fontSize: 11, fontWeight: 800, tw: "font-mono text-center", textColor: color, singleLine: true }),
  );

const tag = (provider, pct, look, marker) => {
  const color = pct === null ? providerColor(provider) : fillColor(providerColor(provider), pct, look);
  const label = marker ? `${abbr(provider.name)}·${marker}` : abbr(provider.name);
  return wingTag(label, pct === null ? "--" : percentText(pct), color);
};

const compact = (list, now, windowMode, look) => {
  const first = list[0];
  if (!first) {
    return {
      leading: Column({ width: WING_WIDTH, tw: "items-center justify-center" }, Led({ text: "TB", dot: 1.3, color: "#ffffffcc" })),
      trailing: null,
    };
  }
  const compactWindow = windowMode === "long" ? "long" : "short";
  const marker = windowMode === "long" ? "7D" : null;
  const pct = topPercent(first, now, compactWindow);
  const second = list[1];
  let trailing;
  if (second) {
    trailing = tag(second, topPercent(second, now, compactWindow), look, marker);
  } else if (windowMode === "both" && first.windows?.[1]) {
    const p2 = usedNow(first.windows[1], now);
    trailing = wingTag("7D", percentText(p2), fillColor(providerColor(first), p2, look));
  } else {
    const wins = first.windows ?? [];
    const win = compactWindow === "long" ? wins[1] ?? wins[0] : wins[0];
    trailing = wingTag(win?.label?.toUpperCase() ?? "LEFT", timeLeft(win, now, false), "#ffffff");
  }
  return { leading: tag(first, pct, look, marker), trailing };
};

/** 22×22 多色 12 点进度环 + 环正中心点阵缩写，完美嵌入 26×26 圆形 minimal 气泡零裁切。 */
const minimalRingSvg = (lit, label, color) => {
  let body = "";
  for (let i = 0; i < 12; i++) {
    const a = -Math.PI / 2 + (i / 12) * Math.PI * 2;
    const cx = (11 + Math.cos(a) * 9.2).toFixed(2);
    const cy = (11 + Math.sin(a) * 9.2).toFixed(2);
    const on = i < lit;
    body += `<circle cx="${cx}" cy="${cy}" r="1.25" fill="${on ? color : "#ffffff"}"${on ? "" : ' fill-opacity="0.22"'}/>`;
  }
  const g = keyGrid(label);
  const step = 0.82;
  const r = 0.36;
  const ox = 11 - ((g.cols - 1) * step) / 2;
  const oy = 11 - ((g.rows - 1) * step) / 2;
  for (let y = 0; y < g.rows; y++) {
    for (let x = 0; x < g.cols; x++) {
      if (g.cells[y * g.cols + x] === 0) continue;
      body += `<circle cx="${(ox + x * step).toFixed(2)}" cy="${(oy + y * step).toFixed(2)}" r="${r}" fill="${color}"/>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 22 22" width="22" height="22">${body}</svg>`;
};

const minimal = (list, now, windowMode, look) => {
  const top = list.reduce((best, p) => {
    const pct = topPercent(p, now, windowMode);
    return pct !== null && (best === null || pct > best.pct) ? { p, pct } : best;
  }, null);
  if (!top) return Led({ text: "-", dot: 1.4, color: "#ffffffcc" });
  const color = fillColor(providerColor(top.p), top.pct, look);
  const svg = minimalRingSvg(litCount(top.pct, 12), abbr(top.p.name), color);
  return h("Image", {
    src: `data:image/svg+xml,${encodeURIComponent(svg)}`,
    width: 22,
    height: 22,
  });
};

/**
 * 一行点阵带 + 行外等宽倒计时（固定总宽 = 416px，与顶部栏左右齐平，倒计时跳动不晃动进度条）。
 * both 模式的第二行（7D）上游不画源名称（NotchIsland.swift:479 传 left: nil），倒计时也更柔和（0.75 透明度）。
 */
const line = (provider, win, now, dot, width, look, withName = true, secondary = false) => {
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
  const barH = Math.round(9 * dot);
  return Row(
    { tw: `items-center gap-[${LINE_GAP}px]`, height: Math.max(barH, 16), fillWidth: true },
    h("Image", {
      key: `line-${provider.id}-${win?.id ?? "none"}`,
      src: `data:image/svg+xml,${encodeURIComponent(svg)}`,
      width,
      height: barH,
      radius: 4,
    }),
    Text({
      text: time,
      width: TIMER_WIDTH,
      fontSize: 11,
      fontWeight: 700,
      tw: "font-mono text-right",
      textColor: secondary ? "#ffffffbf" : "#ffffff",
      singleLine: true,
      shrink: 0,
    }),
  );
};

const expanded = (list, now, look) => {
  const shown = list.slice(0, 3);
  const windowsPer = look.windowMode === "both" ? 2 : 1;
  const dot = shown.length > 1 && windowsPer > 1 ? 1.7 : 2.0;
  const blocks = shown.map((provider) => {
    const wins = pickWindows(provider).filter(Boolean);
    if (provider.balance) {
      return Column(
        { tw: "gap-[3px]", fillWidth: true },
        line(provider, null, now, dot, LINE_WIDTH, look),
        Text({ text: provider.balance.text, fontSize: 11, tw: "font-mono text-[#ffffffcc]" }),
      );
    }
    return Column(
      { tw: "gap-[4px]", fillWidth: true },
      (wins.length ? wins : [null]).map((win, i) => line(provider, win, now, dot, LINE_WIDTH, look, i === 0, i > 0 || look.windowMode === "long")),
    );
  });

  // 宿主已提供 Padding(8, 22, 16, 22)，这里不再叠加外 padding，避免顶部空白过大与内容缩窄
  return Column(
    { gap: 10, fillWidth: true },
    Row(
      { tw: "items-center gap-[8px]", height: 22, fillWidth: true },
      Led({ text: "TOKENBAR", dot: 1.25, color: "#ffffff" }),
      Spacer({ grow: 1 }),
      Key({ text: { short: "5H", long: "7D", both: "5H 7D" }[look.windowMode] ?? "5H 7D", dot: 1.1, compact: true, minWidth: 46, onClick: cycleWindow }),
    ),
    Column({ tw: "gap-[8px]", fillWidth: true }, blocks),
  );
};

export const notch = () => {
  const state = getState();
  const now = nowSeconds();
  const list = activeProviders();
  const look = { ...theme(), windowMode: state.windowMode, round: state.look.round };

  // 临近耗尽或已达阈值时短暂把看板带到刘海前
  const urgent = list.find((p) => (topPercent(p, now, state.windowMode) ?? 0) >= 85);
  const activity = urgent
    ? { id: `urgent-${urgent.id}-${Math.floor(now / 300)}`, expiresAt: (now + 60) * 1000 }
    : undefined;

  return {
    compact: compact(list, now, state.windowMode, look),
    minimal: minimal(list, now, state.windowMode, look),
    expanded: expanded(list, now, look),
    ...(activity ? { activity } : {}),
  };
};

