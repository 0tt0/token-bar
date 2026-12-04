// 机身外壳：设备屏与设置页共用同一块黑色玻璃与内边距。
// transparent 材质下宿主不提供背景/边框/阴影，所以圆角、渐变描边与投影都由这里提供。
import { Box } from "./kit.js";

export const OUTER = 10;
export const BODY = 12;
export const RADIUS = 22;

/** 黑色玻璃机身：顶部 6% 白高光到 35% 高度渐隐，往下纯黑；1px 渐变描边 + 桌面投影。 */
export const frame = (...children) =>
  Box(
    {
      tw: `rounded-[${RADIUS}px]`,
      fillWidth: true,
      linearGradient: {
        angle: 180,
        stops: [
          { color: "#0f0f10", at: 0 },
          { color: "#000000", at: 0.35 },
          { color: "#000000", at: 1 },
        ],
      },
      borderLinearGradient: { from: "#ffffff33", to: "#ffffff0a", angle: 180 },
      shadow: { x: 0, y: 12, blur: 32, spread: -4, color: "#000000a6" },
    },
    ...children,
  );
