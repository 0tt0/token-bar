// 设备屏：黑色玻璃机身 + 123×31 点阵屏 + 按键区。这是 TokenBar 的设计签名所在。
import { h, Box, Row, Column, Key, Dot, Spacer } from "./kit.js";
import { drawPage } from "../led/page.js";
import { abbr, shortName } from "../led/surfaces.js";

import { current, cycleWindow, dragPage, getState, nowSeconds, ordered, pickWindows, providerColor, setPage, setView, theme, toggleHidden, visible } from "../store.js";
import { invalidate } from "../host.js";
import { OUTER, BODY, frame } from "./chrome.js";

/** 初始面板宽：屏宽 = 面板宽 - 2×外边距 - 2×机身内边距 = 492（123×4 整数点距）。 */
export const PANEL_WIDTH = 492 + 2 * OUTER + 2 * BODY;
const SCREEN_WIDTH = PANEL_WIDTH - 2 * OUTER - 2 * BODY;
/** 窗口缩放时的屏宽范围（TokenBar Mini：最小 210，最大 1400）。 */
const MIN_SCREEN = 190;
const MAX_SCREEN = 1400;

/**
 * Canvas 帧输入 → 翻页。三个互相独立的小状态机，各自一个对象：
 *   drag  按下时的横坐标，松手按位移判方向
 *   wheel 累计滚动量 + 锁定时间
 *   tick  上次重绘的整秒（倒计时每秒走一格）
 * 模块级，跨 render 保持。
 */
const drag = { startX: null, pageWidth: 492 };
const wheel = { acc: 0, lockUntil: 0 };
const tick = { lastSecond: -1 };

const DRAG_LIMIT_MAX = 40; // DIP，上游 min(40, 15% 宽)
const DRAG_LIMIT_RATIO = 0.15;
const WHEEL_STEP = 40; // 累计阈值
const WHEEL_LOCK_MS = 500;

const onFrame = (frame) => {
  for (const e of frame.input.events) {
    if (e.type === "pointerdown") {
      drag.startX = e.x;
    } else if ((e.type === "pointerup" || e.type === "pointercancel") && drag.startX !== null) {
      const dx = e.x - drag.startX;
      drag.startX = null;
      const limit = Math.min(DRAG_LIMIT_MAX, drag.pageWidth * DRAG_LIMIT_RATIO);
      if (Math.abs(dx) > limit) dragPage(dx > 0 ? -1 : 1); // 向右拖 = 上一页
    } else if (e.type === "scroll") {
      if (Math.abs(e.dx) < Math.abs(e.dy) || frame.time < wheel.lockUntil) continue;
      wheel.acc += e.dx;
      if (Math.abs(wheel.acc) > WHEEL_STEP) {
        dragPage(wheel.acc > 0 ? 1 : -1);
        wheel.acc = 0;
        wheel.lockUntil = frame.time + WHEEL_LOCK_MS;
      }
    }
  }
  // 倒计时每秒重绘
  const second = Math.round(frame.time / 1000);
  if (second !== tick.lastSecond) {
    tick.lastSecond = second;
    invalidate();
  }
};

const screen = (page) =>
  h("Canvas", {
    key: "screen",
    width: Math.round(page.width),
    height: Math.round(page.height),
    commands: page.commands,
    fps: 30,
    onFrame,
  });

/**
 * 窗口键（5H / 7D / 5H 7D）。固定 minWidth 容纳最宽标签，切换窗口模式时不挤动中间分页点。
 * 当前源只有 ≤1 个窗口时，如实显示该窗口标签并置灰，避免「点了没反应」的困惑。
 */
const WINDOW_KEY_MIN_WIDTH = 72;

const windowKey = (active) => {
  const wins = active?.balance ? [] : (active?.windows ?? []);
  if (wins.length <= 1) {
    return Key({ text: wins[0]?.label ?? "--", on: false, disabled: true, minWidth: WINDOW_KEY_MIN_WIDTH, key: "key-window" });
  }
  const mode = getState().windowMode;
  return Key({ text: { short: "5H", long: "7D", both: "5H 7D" }[mode] ?? "5H 7D", minWidth: WINDOW_KEY_MIN_WIDTH, onClick: cycleWindow, key: "key-window" });
};

/**
 * 按键区。源键显示**全部**源（隐藏的熄灭），否则隐藏后就没有入口恢复了；
 * 当前页由分页点指示。源超过 5 个时源键区横向滚动，右侧键固定；整行固定高度防抖动。
 */
const keysRow = (all, shown, active) => {
  const names = all.length > 2;
  const sourceKeys = all.map((p) =>
    Key({
      text: names ? abbr(p.name) : shortName(p.name),
      color: providerColor(p),
      on: shown.some((q) => q.id === p.id),
      onClick: () => toggleHidden(p.id),
      key: `key-${p.id}`,
    }),
  );
  const left =
    all.length > 5
      ? h("ScrollHorizontal", { grow: 1, minWidth: 0, fillWidth: true }, Row({ tw: "gap-[8px] items-center" }, sourceKeys))
      : Row({ tw: "gap-[8px] items-center" }, sourceKeys);
  return Row(
    { tw: "gap-[8px] items-center", height: 28, fillWidth: true },
    left,
    Spacer({ grow: 1 }),
    shown.length > 1
      ? Row(
          { tw: "gap-[5px] items-center" },
          shown.map((p, i) =>
            Dot({
              color: p.id === active?.id ? providerColor(p) : "#ffffff26",
              size: 7,
              onClick: () => setPage(i),
              key: `dot-${i}`,
            }),
          ),
        )
      : null,
    Spacer({ grow: 1 }),
    windowKey(active),
    Key({ text: "SET", onClick: () => setView("settings"), key: "key-settings" }),
  );
};

/**
 * 机身 + 屏 + 按键。
 * @param {{width?: number, height?: number}} [viewport] 宿主给的面板内容区（DIP）；窗口缩放时点阵跟着变粗
 * @returns {{node: object, height: number}}
 */
export const device = (viewport) => {
  const all = ordered();
  const list = visible();
  const active = current();
  const now = nowSeconds();
  // 屏宽跟随面板内容区宽度：点距 = 屏宽 / 123，面板变宽点阵就变粗。
  // 高度方向不加行：31 行 × 123 列已经吃满 Canvas 的 path points 预算。
  const available = viewport?.width ? viewport.width - 2 * OUTER - 2 * BODY : SCREEN_WIDTH;
  const screenWidth = Math.max(MIN_SCREEN, Math.min(MAX_SCREEN, Math.round(available)));
  drag.pageWidth = screenWidth;
  const page = drawPage({
    width: screenWidth,
    windows: pickWindows(active),
    name: (active?.name ?? "").slice(0, 8),
    color: active ? providerColor(active) : "#ffffff",
    balance: active?.balance ?? null,
    now,
    theme: theme(),
  });

  const body = Column(
    { padding: BODY, gap: 10, fillWidth: true },
    keysRow(all, list, active),
    Box({ radius: Math.round(page.dot * 2.5), tw: "overflow-hidden", background: "#000000" }, screen(page)),
  );

  return {
    node: OUTER > 0 ? Box({ padding: OUTER, fillWidth: true }, frame(body)) : frame(body),
    height: Math.round(page.height) + 2 * BODY + 10 + 30 + 2 * OUTER,
  };
};

export const devicePanel = (viewport) => {
  const { node, height } = device(viewport);
  // flyout 按内容撑高，所以不设 fillHeight / justify；屏宽仍跟随 viewport（宿主缩放或改宽度时点阵变粗）
  return h("Column", { preferredWidth: PANEL_WIDTH, preferredHeight: height, fillWidth: true }, node);
};
