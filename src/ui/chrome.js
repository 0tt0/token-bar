// 机身外壳：设备屏与设置页共用同一块黑色玻璃与内边距。
// transparent 材质下宿主不提供背景/边框，由这里绘制圆角、顶部高光与 1px 渐变描边；
// 不额外叠外部 shadow，避免在 transparent flyout 窗口边缘被硬裁切出半透明矩形框。
import { Box } from "./kit.js";

export const OUTER = 0;
export const BODY = 12;
export const RADIUS = 22;

/** 黑色玻璃机身：顶部 6% 白高光到 35% 高度渐隐，往下纯黑；1px 渐变描边。 */
export const frame = (childrenOrProps, ...rest) => {
  const hasProps = childrenOrProps && typeof childrenOrProps === "object" && !childrenOrProps.type && !Array.isArray(childrenOrProps);
  const extra = hasProps ? childrenOrProps : {};
  const children = hasProps ? rest : [childrenOrProps, ...rest];
  return Box(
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
      ...extra,
    },
    ...children,
  );
};
