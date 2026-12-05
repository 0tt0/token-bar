// 渲染树小工具：不用 htm（省掉 esm.sh 冷启动），纯对象构造 + 几个原子组件。
import { keyGrid } from "../led/page.js";
import { keySvg } from "../led/svg.js";
import { rgba } from "../led/paint.js";
import { textWidth } from "../led/glyphs.js";

/** 构造节点；children 里的 null / undefined / false 会被丢掉，嵌套数组会展平。 */
export const h = (type, props, ...children) => ({
  type,
  props: props ?? {},
  children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false),
});

export const Box = (props, ...children) => h("Box", props, ...children);
export const Row = (props, ...children) => h("Row", props, ...children);
export const Column = (props, ...children) => h("Column", props, ...children);
export const Text = (props, ...children) => h("Text", props, ...children);
export const Spacer = (props = {}) => h("Spacer", props);

/** 点阵文字（内联 SVG）。dot=1.8 时 7 行高 ≈ 13 DIP。 */
export const Led = ({ text, color = "#ffffff", on = true, dot = 1.8 }) =>
  h("Image", {
    svg: keySvg(keyGrid(text), { dot, color, on }),
    width: Math.max(1, Math.ceil(textWidth(text, 1) * dot)),
    height: Math.ceil(7 * dot),
  });

/**
 * LED 胶囊键（对齐上游 DotKeyFace / NotchPill）：黑底胶囊 + 1px 源色描边 + 点阵文字。
 * 亮 = 源色并带同色 45% 描边；灭 = 白 50% + 描边 18%。悬停微亮，按下 scale(0.94)。
 */
export const Key = ({ text, color = "#ffffff", on = true, dot = 1.8, compact = false, minWidth = 0, onClick, disabled = false, key }) =>
  h(
    "Button",
    {
      ...(key ? { key } : {}),
      tw: compact ? "rounded-full px-[6px] py-[3px]" : "rounded-full px-[8px] py-[5px]",
      background: compact ? "#ffffff14" : "#000000b8",
      borderWidth: 1,
      borderColor: on ? rgba(color, 0.45) : "#ffffff2e",
      center: true,
      shrink: 0,
      ...(minWidth > 0 ? { minWidth } : {}),
      ...(!disabled ? { hover: { background: compact ? "#ffffff29" : "#ffffff1a" } } : {}),
      pressed: { transform: { scale: 0.94 }, opacity: 0.82 },
      // 只有真的有回调时才传 onClick：宿主不接受 undefined（报 expected a function handler）
      ...(onClick ? { onClick } : {}),
      ...(disabled ? { disabled: true } : {}),
    },
    Led({ text, color, on, dot }),
  );

/** 指示点（分页 / 状态）。 */
export const Dot = ({ color = "#ffffff", size = 6, onClick, key }) =>
  h("Box", {
    ...(key ? { key } : {}),
    width: size,
    height: size,
    radius: size / 2,
    background: color,
    shrink: 0,
    ...(onClick ? { onClick } : {}),
  });

/** 细分割线。 */
export const Hairline = () => h("Box", { height: 1, fillWidth: true, background: "#ffffff1f" });
