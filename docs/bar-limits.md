# 宿主能力落差清单（Metrix.Bar 0.4.2 实测）

范围：`src/led/*`、`src/ui/*` 的每一处「TokenBar 源码能力 → Metrix.Bar 能力」落差与替代方案。
数值规格见 [spec-led.md](spec-led.md)。

## 1. 点阵绘制

| 源码能力 | 落差 | 替代 |
| --- | --- | --- |
| `shadow(color:opacity:radius:)` 逐点辉光 | Canvas 2D 命令只有 `rect/line/circle/path/text/image/clip/transform`，**没有 shadow / blur / gradient** | 亮区每点叠一个 `1.9×点径`、`alpha 0.10×glow` 的无圆角 `rect`；相邻块重叠成连续光带，近似 `shadowBlur` |
| 每点一个 `Path(ellipseIn:)` | 宿主每棵树 **≤8192 条命令、≤65536 个 path points**；实测 `circle` ≈12 points、`rect` ≈4、带圆角 `rect` ≈8 | 圆点全部用 `circle`（123×31 = 3813 点 ≈ 45.8k points），辉光层用无圆角 `rect`；单页最坏情况（100% 填充 + 双窗口 + glow 2）≈ 56.5k points / 6.4k 命令，仍在预算内 |
| Canvas `text` + 像素字体 | Canvas `text` 命令没有 font 属性，加载不了点阵字体 | 全部文字自绘 5×7 字模 |
| `RoundedRectangle` 裁剪点阵面板 | Canvas 没有圆角裁剪 | 外层 `Box`（`radius = 2.5×dot` + `tw="overflow-hidden"`）包住 Canvas |
| 屏面板圆角 `dot × 2.5`（连续圆角） | 宿主 `radius` 是普通圆角 | 直接用 `radius`，视觉差异可忽略 |

**预算守卫**：`drawPage` 生成命令后用 `withinBudget()` 检查，超了就先砍辉光层重画；
`test/led.test.js` 断言单/双窗口最坏情况都在预算内。

## 2. 菜单栏

| 源码能力 | 落差 | 替代 |
| --- | --- | --- |
| `NSImage` 彩色 LED 条 + 彩色百分比（每源一段） | `tray.content` / `tray.iconAnimation` 的内联 SVG 会被宿主**模板化成单色**；节点白名单只有 `Row/Column/Text/Spacer/Chart/Icon`，没有 Canvas | 点阵条与 12 点环保留形状，颜色交给系统模板色；百分比用系统字体的 `Text`。AI 身份色在菜单栏不可见 |
| 菜单栏宽度自适应 | `tray.content` 根 `width` 是硬裁剪边界（16..240） | 按内容估算宽度：`Σ(17 + 3 + 字符数 × 12 × 0.62) + 段距`，clamp 到 16..240，放不下就不再追加源 |
| `Icon svg` 体积 | `tray.content` 的 `Icon svg` **≤2048 字节** | LED 条（10 点）与 12 点环（12 点）用零长度线段 path 压缩后约 300–500 字节 |
| Control Center 12 点环控件 | 宿主没有 Control Center 控件 | `tray.iconAnimation`：静态首帧（`intervalMS: 0`）；最紧源 ≥85% 时播 8 帧呼吸动画 |

## 3. 刘海

| 源码能力 | 落差 | 替代 |
| --- | --- | --- |
| `NotchShape`（顶部两角内凹 7pt、底部圆角 10/24pt） | 宿主刘海形状固定 | 用普通圆角；展开态是完整面板树 |
| 展开态每源一块 9 行点阵带（Canvas） | 3 源 × 2 窗口 = 6 行 Canvas 会超出 path points 预算 | 展开态的点阵行改用 `Image` + data URI 的多色 SVG（path 压缩后每行约 20 KB） |
| 行外等宽倒计时 `Text(timerInterval:)` | 宿主没有 `timerInterval` | 每秒重绘时用 `countdown()` 生成 `3:53:56` / `4D 12H` |
| 悬停 0.6s 展开 / 0.1s 收起 | 宿主控制展开时机 | 交给宿主；`notch.activity` 在最紧源 ≥85% 时短暂把看板带到刘海前 |
| 顶部 `TOKENBAR` + `AJUSTES` 胶囊 + `IA TODAS >` | 宿主没有「打开设置页」API | 顶部保留 `TOKENBAR` + 窗口键 + `SET`（切到面板内设置视图） |

## 4. 小组件

| 源码能力 | 落差 | 替代 |
| --- | --- | --- |
| `DotCanvas`（SwiftUI Canvas） | 小组件**不支持 Canvas / tw / 回调 / 交互控件** | `Image src="data:image/svg+xml,…"` 多色点阵（已实测保留颜色） |
| 面板圆角 10pt / 细行圆角 6pt | 小组件 `Image` 只有 `radius`；SVG 自身不带圆角 | 用 `Image` 的 `radius` 近似（点阵本身不带底色，圆角主要影响裁剪） |
| 锁屏配件（accessoryRectangular / Circular / Inline / Corner） | 宿主只有 small / medium / large 三族 | 不复刻；small 的 hero + 细行布局覆盖了同样的信息 |
| 各 OS 物理比例不同 | small/medium/large 在 macOS / Windows / KDE 上比例不同 | 按 `$metrix.platform` 选尺寸表（`src/ui/widget.js` 的 `SIZES`） |
| 大号小组件 header 的点阵 `TOKENBAR` | 小组件 `Text` 不支持 `letterSpacing` 等面板属性 | header 用 `Image` 画点阵 `TOKENBAR`，右侧用 `Text` 显示条目数 |

## 5. 面板与交互

| 源码能力 | 落差 | 替代 |
| --- | --- | --- |
| 拖拽时页面跟手偏移（每帧重绘） | 每帧重绘 3.8k–6.4k 条命令代价高 | 只在松手时判定（阈值 ±40px，不循环）；分页点与源键提供等价入口 |
| 鼠标侧滚轮 / 触控板双指 | Canvas `input.events` 提供 `scroll {dx, dy}` | `|dx| ≥ |dy|` 且累计 >60 触发一步，450ms 锁 |
| 设置窗口（独立 520×560 窗口，四页 tab） | 面板内没有独立窗口 | 面板内 LED 风格设置视图（`preferredHeight: 560` + `Scroll`） |
| `LEDChoice` / `LEDSwitch` / `LEDSwatches` / `LEDDots` | 宿主 `Segmented` / `Switch` 是原生样式 | 自绘 LED 开关（40×20 胶囊 + 12pt 旋钮）、色板圆点（选中 2px 白环）、12 点亮度条；分段用 LED 键 |
| 设置项标签用点阵字（LEDText） | 字模只有大写 A–Z / 数字 / 少量符号，**画不了中文** | 分段与键用英文 LED 词（`ROUND`/`SQUARE`、`BARS`/`RING`/`BOTH`、`AUTO`/`EN`/`ZH`），中文说明放左侧普通 `Text` |
| 交通灯按钮、`pip.exit`、EDITAR 键 | 宿主无关的系统级控件 | 省略；`SET` 键进设置 |
| 设备内外观抽屉（`DeviceEditor`） | 同上 | 合并进设置的「外观」页 |
| 机身 `liquidGlass` 变体 | 宿主 material 只有 `glass / solid / transparent` | 用纯黑机身 + 顶部 6% 白高光 + 渐变描边（`material="solid"`） |

## 5b. 无边框悬浮窗口（TokenBar 的 device / Mini 形态）

TokenBar 的签名形态是**独立无边框设备窗口**（620×226，⌘+/⌘- 等比缩放、⌘⌃F 全屏）与**置顶 Mini 浮窗**
（420×150 基准，跨全屏 app）。宿主全部支持，本仓按 Mini 形态实现：

| 源码能力 | 宿主实现 |
| --- | --- |
| 无边框窗口 | `<bar open-mode="window" window-style="frameless">` |
| 机身浮在桌面（无宿主底色 / 边框 / 阴影） | `<bar material="transparent">` + 机身节点 `shadow: { x: 0, y: 12, blur: 32, spread: -4, color: "#000000a6" }` |
| ⌘+ / ⌘- 等比缩放 | 屏宽读 `env.viewport.width`，`dot = 屏宽 / 123`（clamp 190–1400）；窗口拉宽点阵就变粗 |
| 高度富余时加行 | **做不到**：31 行 × 123 列已吃满 Canvas 预算，加行必然超 `path points` 上限。改为机身垂直居中（`fillHeight` + `justify: "center"`） |
| Mini 始终置顶 | `$metrix.panel.setAlwaysOnTop(true)`，在 `lifecycle/start` 应用一次；设置里可关 |
| 无标题栏时的拖动区 | 机身 `dragWindow: true`；屏（Canvas）是交互区，不参与拖动，用于拖拽翻页 |

## 6. 数据与设置

| 源码能力 | 落差 | 替代 |
| --- | --- | --- |
| 读取 Claude Code statusline（`~/.tokenbar/claude-tee.sh`） | 宿主**没有 shell / 进程能力** | 走 aiusage.bar 的官方用量接口：钥匙串 / `~/.claude/.credentials.json` + `api.anthropic.com/api/oauth/usage` |
| `~/.codex/sessions` 解析 | 同上 | `~/.codex/auth.json` + `chatgpt.com/backend-api/wham/usage` |
| Copilot / Windsurf / Cursor / Kiro / GLM / Kimi / Droid / Amp 连接器 | 各自依赖进程或私有接口 | 不复刻；用内置 4 源 + 自定义中转站覆盖 |
| `~/.tokenbar/providers/*.json` 自定义 AI | 宿主读文件可以，但没有「用户自己写 JSON」的入口 | 中转站表单（类型 / 地址 / 路径 / User ID / API Key） |
| 钥匙串存 API Key（每源一条） | 宿主 secret input 总量 **≤2560 字节** | 全部中转站 key 存一个 `relayTokens` secret（JSON），写入前校验字节数并给出明确错误 |
| Wi-Fi 配对、QR、Cloudflare 服务器、本地 API、Webhook | 宿主没有对应能力（`http-ingress` 需用户另开） | 不复刻 |
| 通知（80% / 95% / reset） | 宿主 `Notification` 需要 `apis="notification"`，且要 `tag` 去重 | `new Notification(title, { body, tag, group: "token-bar" })`，每个 (源, 窗口, 阈值) 每周期只发一次 |
| 多语言 AUTO / PT / EN | 宿主没有 `languagechange` | EN + zh-Hans，跟随 `$metrix.app.locale`；设置里可强制 |

## 7. 宿主侧的坑（实测）

- **`tw` 不支持 `uppercase` / `brightness-*` / `active:scale-*`**：未知工具类会让 render 直接失败；
  `active:scale-[…]` 报「native state cannot reset this flag or replace append-only transform」。
  按下效果用 `pressed: { transform: { scale: 0.94 }, opacity: 0.82 }`。
- **`Button` 不接受 `title` / `tooltip`**（`tooltip` 报「prop value cannot be converted」）：按键不带提示。
- **小组件 `Text` 不接受 `letterSpacing` / `textAlign`**，小组件 `Column` 不接受 `justify`。
- **`linearGradient` 会盖住 `background`**：机身用不透明 stops（`#0f0f10 → #000000`），
  用半透明白会让宿主 material 底色透出来，在 35% 处出现一条硬边。
- **渲染树 2 MiB 序列化上限**：小组件四个面板逐点 `<circle>` 会撑爆；改用零长度线段 + `stroke-linecap: round`
  的 path（每点约 14 字节，省 4–5 倍）。另外用 `$metrix.outputs()` 只生成宿主请求的尺寸。
- **`props.key` 必须是 string**：`undefined` 会报「expected a string」，用 `...(key ? { key } : {})` 展开。
- **Canvas `onFrame` 的 `input.events`** 提供 pointerdown/move/up 与 scroll，可实现拖拽/滚轮翻页；
  `/v0/check` 无法模拟指针输入，这部分只能真机验证。
- **`setAlwaysOnTop` 不能在 `event("panel")` 里调用**：它会持久化并**重建窗口**，面板刚打开就被关掉。
  只在 `lifecycle/start` 应用一次、之后仅在用户拨开关时调用。
- **不要把窗口高度喂给点阵**：`env.viewport.height` → 加行 → `preferredHeight` 变大 → `viewport.height` 再变大，
  循环膨胀（本仓曾把 `preferredHeight` 从 206 撑到 330）。点阵高度固定 31 行，窗口拉高只做垂直居中。
- **frameless + transparent 窗口首次布局较慢**（实测 `phase` 要 6–12s 才到 `laid_out`），不是卡死。
