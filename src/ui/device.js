// 设备屏：黑色玻璃机身 + 123×31 点阵屏 + 按键区。这是 TokenBar 的设计签名所在。
import { h, Box, Row, Column, Key, Dot, Spacer } from "./kit.js";
import { drawPage } from "../led/page.js";
import { abbr, shortName } from "../led/surfaces.js";
import { t } from "../i18n.js";
import {
  visible, ordered, current, pickWindows, providerColor, theme, lang, getState,
  setPage, toggleHidden, cycleWindow, dragPage, stepPage, setView,
} from "../store.js";
import { invalidate } from "../host.js";

/** 初始面板宽度与内边距：屏宽 = 面板宽 - 2×外边距 - 2×机身内边距。 */
export const PANEL_WIDTH = 536;
const OUTER = 10;
const BODY = 12;
const SCREEN_WIDTH = PANEL_WIDTH - 2 * OUTER - 2 * BODY;
/** 窗口缩放时的屏宽范围（TokenBar Mini：最小 210，最大 1400）。 */
const MIN_SCREEN = 190;
const MAX_SCREEN = 1400;

/** 拖拽 / 滚轮状态（模块级，跨 render 保持）。 */
const gesture = { startX: null, wheel: 0, wheelLock: 0, lastSecond: -1, pageWidth: 492 };

const onFrame = (frame) => {
  const now = Math.round(frame.time / 1000);
  for (const e of frame.input.events) {
    if (e.type === "pointerdown") {
      gesture.startX = e.x;
    } else if ((e.type === "pointerup" || e.type === "pointercancel") && gesture.startX !== null) {
      const dx = e.x - gesture.startX;
      gesture.startX = null;
      // 上游：limit = min(40, 15% 宽)，不循环（dragPage 是 clamp）
      const limit = Math.min(40, gesture.pageWidth * 0.15);
      if (dx < -limit) dragPage(1);
      else if (dx > limit) dragPage(-1);
    } else if (e.type === "scroll") {
      if (Math.abs(e.dx) < Math.abs(e.dy)) continue;
      if (frame.time < gesture.wheelLock) continue;
      gesture.wheel += e.dx;
      // 上游：阈值 40，末页继续滚不会跳回首页（clamp 不循环），锁定 0.5s
      if (Math.abs(gesture.wheel) > 40) {
        dragPage(gesture.wheel > 0 ? 1 : -1);
        gesture.wheel = 0;
        gesture.wheelLock = frame.time + 500;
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

/**
 * 窗口键（5H / 7D / 5H 7D）。当前源只有 ≤1 个窗口时，三种模式结果相同，
 * 这时如实显示该窗口的标签并置灰，避免「点了没反应」的困惑。
 */
const windowKey = (active) => {
  const wins = active?.balance ? [] : (active?.windows ?? []);
  if (wins.length <= 1) {
    return Key({ text: wins[0]?.label ?? "--", on: false, disabled: true, key: "key-window" });
  }
  const mode = getState().windowMode;
  return Key({ text: { short: "5H", long: "7D", both: "5H 7D" }[mode] ?? "5H 7D", onClick: cycleWindow, key: "key-window" });
};

/**
 * 按键区。源键显示**全部**源（隐藏的熄灭），否则隐藏后就没有入口恢复了；
 * 当前页由分页点指示。源超过 5 个时源键区横向滚动，右侧键固定。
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
    { tw: "gap-[8px] items-center", fillWidth: true },
    left,
    Spacer({ grow: 1 }),
    shown.length > 1
      ? Row(
          { tw: "gap-[6px] items-center" },
          shown.map((p, i) =>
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
  const language = lang();
  const all = ordered();
  const list = visible();
  const active = current();
  const now = Math.round(Date.now() / 1000);
  // 屏宽跟随面板内容区宽度：点距 = 屏宽 / 123，面板变宽点阵就变粗。
  // 高度方向不加行：31 行 × 123 列已经吃满 Canvas 的 path points 预算。
  const available = viewport?.width ? viewport.width - 2 * OUTER - 2 * BODY : SCREEN_WIDTH;
  const screenWidth = Math.max(MIN_SCREEN, Math.min(MAX_SCREEN, Math.round(available)));
  gesture.pageWidth = screenWidth;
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
    { padding: BODY, gap: 8, fillWidth: true },
    Box({ radius: Math.round(page.dot * 2.5), tw: "overflow-hidden", background: "#000000" }, screen(page)),
    keysRow(all, list, active),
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
      // transparent 材质下宿主不给边框与阴影，机身自己投影才能浮在桌面上
      shadow: { x: 0, y: 12, blur: 32, spread: -4, color: "#000000a6" },
    },
    body,
  );

  return {
    node: Box({ padding: OUTER, fillWidth: true }, frame),
    height: Math.round(page.height) + 2 * BODY + 8 + 30 + 2 * OUTER,
  };
};

export const devicePanel = (viewport) => {
  const { node, height } = device(viewport);
  // flyout 按内容撑高，所以不设 fillHeight / justify；屏宽仍跟随 viewport（宿主缩放或改宽度时点阵变粗）
  return h("Column", { preferredWidth: PANEL_WIDTH, preferredHeight: height, fillWidth: true }, node);
};
