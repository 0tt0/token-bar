// LED 风格控件：开关 / 色板 / 亮度条 / 分段 / 字段行 / 分节标题。
// 全是无状态展示组件，状态与回调由调用方传入。
import { Box, Row, Text, Key, Led, Hairline } from "./kit.js";
import { SWATCHES, UI } from "../led/theme.js";

export const Label = (text) =>
  Text({ text: String(text).toUpperCase(), fontSize: 11, fontWeight: 600, letterSpacing: 0.6, tw: "text-[#ffffffb3]", singleLine: true, shrink: 0 });

/** LED 开关：40×20 胶囊 + 12pt 旋钮（TokenBar 的 LEDSwitch）。 */
export const Switch = ({ on, onClick, disabled = false, accent = UI.ok }) =>
  Box(
    {
      width: 40,
      height: 20,
      radius: 10,
      shrink: 0,
      background: on ? `${accent}33` : "#ffffff14",
      borderWidth: 1,
      borderColor: on ? `${accent}99` : "#ffffff33",
      ...(onClick ? { onClick } : {}),
      ...(disabled ? { disabled: true } : {}),
    },
    Box({ absolute: true, left: on ? 24 : 4, top: 3, width: 12, height: 12, radius: 6, background: on ? accent : "#ffffff80" }),
  );

/** 8 色预设色板，选中加 2px 白环。 */
export const Swatches = ({ value, onPick }) =>
  Row(
    { tw: "gap-[6px] items-center" },
    SWATCHES.map((color) =>
      Box(
        {
          width: 20,
          height: 20,
          radius: 10,
          borderWidth: 2,
          borderColor: color.toLowerCase() === String(value).toLowerCase() ? "#ffffff" : "#00000000",
          center: true,
          onClick: () => onPick(color),
        },
        Box({ width: 14, height: 14, radius: 7, background: color }),
      ),
    ),
  );

/** 12 点 LED 亮度条：点第 i 个点 → 亮度 i×2/11（0–2）。 */
export const Brightness = ({ value, onPick }) =>
  Row(
    { tw: "gap-[5px] items-center" },
    Array.from({ length: 12 }, (_, i) => {
      const v = (i * 2) / 11;
      const lit = value > 0 && v <= value + 1e-6;
      return Box({ width: 9, height: 9, radius: 5, background: lit ? "#ffffff" : "#ffffff33", onClick: () => onPick(v) });
    }),
  );

/** LED 键分段。label 只能是字模支持的大写英文，说明放在左侧 Label。 */
export const Choice = ({ options, value, onPick, dot = 1.8, compact = false, gap = 6 }) =>
  Row(
    { tw: `gap-[${gap}px] items-center` },
    options.map((o) =>
      Key({
        text: o.label,
        color: o.value === value ? UI.accent : "#ffffff",
        on: o.value === value,
        dot,
        compact,
        onClick: () => onPick(o.value),
        key: o.key,
      }),
    ),
  );

export const Field = (label, ...children) =>
  Row({ tw: "items-center justify-between gap-[12px] min-w-0", height: 26, fillWidth: true }, Label(label), ...children);

export const SectionTitle = (text) =>
  Row({ tw: "items-center gap-[8px] pt-[4px]", fillWidth: true }, Led({ text, dot: 1.5, color: "#ffffffb3" }), Hairline());
