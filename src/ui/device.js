// 设备屏：黑色玻璃机身 + 123×31 点阵屏 + 按键区。这是 TokenBar 的设计签名所在。
import { h, Box, Row, Column, Key, Dot, Spacer } from "./kit.js";
import { drawPage } from "../led/page.js";
import { abbr, shortName } from "../led/surfaces.js";
import { t } from "../i18n.js";
import {
  visible, current, pickWindows, providerColor, theme, lang, getState,
  setPage, toggleHidden, cycleWindow, dragPage, stepPage, setView,
} from "../store.js";
import { invalidate } from "../host.js";

/** 面板宽度与内边距：屏宽 = 面板宽 - 2×外边距 - 2×机身内边距。 */
export const PANEL_WIDTH = 536;
const OUTER = 10;
const BODY = 12;
const SCREEN_WIDTH = PANEL_WIDTH - 2 * OUTER - 2 * BODY;

/** 拖拽 / 滚轮状态（模块级，跨 render 保持）。 */
const gesture = { startX: null, wheel: 0, wheelLock: 0, lastSecond: -1 };

const onFrame = (frame) => {
  const now = Math.round(frame.time / 1000);
  for (const e of frame.input.events) {
    if (e.type === "pointerdown") {
      gesture.startX = e.x;
    } else if ((e.type === "pointerup" || e.type === "pointercancel") && gesture.startX !== null) {
      const dx = e.x - gesture.startX;
      gesture.startX = null;
      if (dx < -40) dragPage(1);
      else if (dx > 40) dragPage(-1);
    } else if (e.type === "scroll") {
      if (Math.abs(e.dx) < Math.abs(e.dy)) continue;
      if (frame.time < gesture.wheelLock) continue;
      gesture.wheel += e.dx;
      if (Math.abs(gesture.wheel) > 60) {
        stepPage(gesture.wheel > 0 ? 1 : -1);
        gesture.wheel = 0;
        gesture.wheelLock = frame.time + 450;
      }
    }
  }
  // 倒计时每秒重绘
  if (now !== gesture.lastSecond) {
    gesture.lastSecond = now;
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

const keysRow = (list, active, language) => {
  const names = list.length > 2;
  return Row(
    { tw: "gap-[8px] items-center", fillWidth: true },
    list.map((p) =>
      Key({
        text: names ? abbr(p.name) : shortName(p.name),
        color: providerColor(p),
        on: p.id === active?.id,
        onClick: () => toggleHidden(p.id)
      }),
    ),
    Spacer({ grow: 1 }),
    list.length > 1
      ? Row(
          { tw: "gap-[6px] items-center" },
          list.map((p, i) =>
            Dot({
              color: p.id === active?.id ? providerColor(p) : "#ffffff26",
              size: 10,
              onClick: () => setPage(i),
              key: `dot-${i}`,
            }),
          ),
        )
      : null,
    Spacer({ grow: 1 }),
    Key({ text: { short: "5H", long: "7D", both: "5H 7D" }[getState().windowMode] ?? "5H 7D", onClick: cycleWindow, key: "key-window" }),
    Key({ text: "SET", onClick: () => setView("settings"), key: "key-settings" }),
  );
};

/**
 * 机身 + 屏 + 按键。
 * @returns {{node: object, height: number}}
 */
export const device = () => {
  const language = lang();
  const list = visible();
  const active = current();
  const now = Math.round(Date.now() / 1000);
  const page = drawPage({
    width: SCREEN_WIDTH,
    windows: pickWindows(active),
    name: active?.name ?? "",
    color: active ? providerColor(active) : "#ffffff",
    balance: active?.balance ?? null,
    now,
    theme: theme(),
  });

  const body = Column(
    { padding: BODY, gap: 8, fillWidth: true },
    Box({ radius: Math.round(page.dot * 2.5), tw: "overflow-hidden", background: "#000000" }, screen(page)),
    keysRow(list, active, language),
  );

  const frame = Box(
    {
      tw: "rounded-[22px]",
      fillWidth: true,
      // 纯黑机身 + 顶部 6% 白高光（到 35% 高度处渐隐）
      // 机身完全不透明：顶部是黑 + 6% 白的高光，往下渐隐到纯黑。
      // （用半透明白会让宿主的 material 底色透出来，在 35% 处出现一条硬边）
      linearGradient: {
        angle: 180,
        stops: [
          { color: "#0f0f10", at: 0 },
          { color: "#000000", at: 0.35 },
          { color: "#000000", at: 1 },
        ],
      },
      borderLinearGradient: { from: "#ffffff33", to: "#ffffff0a", angle: 180 },
    },
    body,
  );

  return {
    node: Box({ padding: OUTER, fillWidth: true }, frame),
    height: Math.round(page.height) + 2 * BODY + 8 + 30 + 2 * OUTER,
  };
};

export const devicePanel = () => {
  const { node, height } = device();
  return h("Column", { preferredWidth: PANEL_WIDTH, preferredHeight: height, fillWidth: true }, node);
};
