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
`tests/led.test.js` 断言单/双窗口最坏情况都在预算内。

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

**用户侧：加进桌面是两步，第二步最容易漏。** 宿主的小组件是「一个通用 Metrix.Bar 组件 + 事后选看板」：

1. 右键桌面 → **编辑小组件** → 找到 **Metrix.Bar** → 添加（小 / 中 / 大任选）
2. **右键刚放下的小组件 → 编辑小组件 → Dashboard 选 TokenBar**

跳过第 2 步就会一直看到 appex 自带的提示：`Choose a dashboard` / `No dashboards available`。
（这两句来自 `MetrixWidgets.appex`：`"Open Metrix.Bar and add or enable a dashboard that supports widgets."`、
`"Right-click this widget, then edit it to choose a dashboard."`）

实测 `$metrix.outputs()` 真实返回值（0.4.2）：

```json
{ "tray": true, "panel": false, "widget": { "known": true, "families": [] } }
```

`known: true` = 宿主认这个看板支持小组件；`families: []` = 桌面上还没放任何尺寸。
所以「看板支持小组件」和「桌面上有小组件」是两件事，前者在 `.bar` 里声明 `widget="true"` 就够了。

**渲染成本与 512 KiB 硬上限**：小组件有独立的字节预算（宿主二进制里的
`widget catalog exceeds %d bytes` / `widget usage exceeds size limit`，文档写明 **512 KiB**）。
超了就表现为桌面上的 **`Update failed` / `更新失败`**，而不是报错或空白。

三档同时放在桌面时合计必须 < 512 KiB。经验数据（同一份数据、三档一起）：

| SVG 编码 | 合计 | 结果 |
| --- | --- | --- |
| 逐点 `M1.89 1.89h.01`（两位小数） | 646 KiB | **超限 → Update failed** |
| `stroke-dasharray` 把整行压成一条线 | 86 KiB | 宿主渲染器**不支持 dasharray**，点会糊成实心横条 |
| 逐点 + 整数圆心 `M365 177h.01`（当前） | **441 KiB** | 通过，余量 71 KiB |

**预算守卫**：`tests/widget-budget.test.js` 用最坏情况（3 源 × 2 窗口 × 100% × `both`）真跑一遍 `widget()`，量三档序列化后的字节并断言 ≤ 512 KiB 的 90%；跑 `pnpm test` 即触发，回归时数字一变就会红。

整数圆心的做法：点距取整（`<Image>` 会把 SVG 等比缩回目标尺寸，所以视觉不变），
点径保持 0.84 / 0.78 的比例，不加半格偏移，viewBox 向负方向让出半个点径避免裁边。

`render()` 里也按 `outputs.widget.families` 只生成被请求的档位；
`known` 但没有 `families`（还没放小组件）时只生成 `small` 供画廊预览。

**刷新节奏由系统决定**，不走 `.bar` 的 `refresh`：macOS 会按自己的节奏向扩展要新时间线，
而 Worker 侧的 `scheduled` 在有小组件需求时最低 1 分钟一次。所以小组件上的倒计时会比面板滞后。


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

## 5b. 机身浮在桌面（transparent 材质）

面板保持 **flyout**（菜单栏弹窗），但用 `material="transparent"` 去掉宿主的填充、边框与阴影，
让黑色机身自己浮在桌面上：

| 需求 | 实现 |
| --- | --- |
| 无宿主底色 / 边框 / 阴影 | `<bar material="transparent">`（flyout 下宿主默认会保留圆角与阴影，transparent 时移除） |
| 机身自己有边界 | 圆角 22 + 1px 渐变描边（白 20%→4%）+ 顶部 6% 白高光 |
| 机身自己有投影 | 机身节点 `shadow: { x: 0, y: 12, blur: 32, spread: -4, color: "#000000a6" }` |
| 面板变宽时点阵变粗 | 屏宽跟随 `env.viewport.width`，`dot = 屏宽 / 123`（clamp 190–1400） |

**窗口专用的能力不适用**（用户明确不要独立窗口）：`dragWindow` 拖动区、`setAlwaysOnTop` 置顶、
`window-style="frameless"` 都已移除。高度富余时也不加行——31 行 × 123 列已吃满 Canvas 的
`path points` 预算，加行必然超限。

**自动化验证的坑**：flyout 是 popover，**失焦即关**。用 `metrixbar://panel/<id>` 从命令行打开时，
Metrix.Bar 不在前台，面板会立刻关闭（`GET /ui` 一直 `closed`）。渲染正确性改用 `/v0/check`
的 `screenshot.target: "panel"` 验证——它不涉及窗口状态，能稳定出图。

## 5c. 与上游的逻辑差异（逐项核对后的处置）

按上游源码逐项核对了数据模型、告警、各 surface 取值与配色，处置如下。

**已对齐上游**

| 项 | 上游 | 处置 |
| --- | --- | --- |
| 百分比上限 | `usedPercent` 可 >100，点阵显示 `min(round,999)%` | `clampPct` 只保留下界，超用会显示 `143%` |
| 窗口模式默认值 | `short` | 默认 `short`（原来是我方 `both`） |
| 窗口标签 | `label(minutes)`：整除才升级单位 | `100m` / `36h` / `31d` 保留原单位，不再四舍五入成 `2H` / `2D` / `1M` |
| Gemini 窗口 | 按 family 聚合（pro / flash / lite），每族取最紧，标签固定 `PRO` / `FL` / `LT` | 改为 family 聚合（原来每模型一个窗口、按用量降序） |
| Claude 缺 `five_hour` | 补 0% 占位（注释：「para 5h e 7d nunca trocarem de lugar」） | 补占位，避免 short 模式错显示成 7D |
| 刘海倒计时 | 只有 `resetsAt` 在未来才倒计时，其余 `--:--` | 无 `resetsAt` 与已重置都显示 `--:--`（点阵屏仍是 `OK`） |
| 刘海 compact | trailing 倒计时取 `compactWindow`（long → 长窗）；无数据显示 `--`；long 模式带 `7D` 标记；颜色走 `theme.fill` | 全部对齐（原来固定取 `windows[0]`，long 模式下显示的是 5H 的倒计时） |
| 刘海 minimal | 12 点环 + 环内缩写 | 加环内缩写，颜色走 `fillColor` |
| 刘海 expanded | both 模式第二行不画源名称 | 第二行不画名称 |
| 点亮点数 | `Int((clamp(p,0,100)/100*total).rounded())`，无下限 | 去掉「至少亮 1 点」（0 < pct < 5% 时原来多亮 1 点） |
| 小组件标题 | 多源 + 非 both → `CLAUDE`；both → `CL 5H` | 标题规则照 `WidgetItems.make` 重写；both 取**全部**窗口 |
| 小组件列数 | medium 单条 1 列、large ≤2 条 1 列 | 按条目数决定列数 |
| 小组件 large header | 相对更新时间 | 改为相对时间（原来是条目数） |
| 小组件细行 | 用 `item.title`，右侧只有 `%` | 用 `entry.title`，不重复窗口标签 |
| 滚轮翻页 | clamp 不循环，阈值 40，锁 0.5s | 不循环（原来会跳回首页），阈值 40，锁 500ms |
| 拖拽阈值 | `min(40, 15% 宽)` | 改为 `min(40, 15% 屏宽)` |
| 设备屏名称 | `shortName` 取前 8 字符 | 截断 8 字符 |
| 变音字符 | `diacriticInsensitive`（Ç→C、Ã→A） | NFD 折叠 |
| 隐藏逻辑 | setter 清洗已消失的源；不重置 index | 切换前清洗陈旧 id；page 保留相对位置 |
| 告警记录 | `alertsSent` 只增不删 | 不因源失败丢记录（原来会重复通知）；40 天淘汰 |
| 告警周期 | desktop `SAME_CYCLE = 300` | 加 300s 容差（`reset_after_seconds` 每轮不同会导致每次刷新都重发） |
| 重置通知 | `armed[key] = resetsAt`，到期即发（与当前 `resetsAt` 无关），6h 新鲜度 | 改为 armed 方案（原来要求本轮仍是旧周期，源一翻周期就永久漏报） |
| 告警范围 | 全部窗口 | 全部窗口（原来只查前 2 个） |
| 告警开关 | webhook 变体无论开关都记账 | 关掉也记账，重新打开不补发 |

**我方扩展（保留）**

- 窗口键在当前源 ≤1 个窗口时置灰并显示该窗口标签（上游恒为模式文案）
- 菜单栏 ≥85% 的 8 帧呼吸动画（上游无动画）
- 余额型 BAL 布局、Claude 的 opus / sonnet / oauth_apps 附加窗口、Grok 与中转站
- 小组件面板的标题绘制守卫、双窗口带标签避让（上游无条件绘制，可能重叠）

**受宿主限制、无法对齐**

- 菜单栏 240px 宽度上限（上游不限），超出部分静默丢弃
- 菜单栏被模板化成单色（上游彩色）
- 刘海 / 菜单栏没有自驱刷新：宿主 `scheduled` 频率未知，面板关闭时刘海倒计时会冻结（上游用 `Text(timerInterval:)` 每秒自走）
- 拖拽不跟手（松手才判定）；上游用 `predictedEndTranslation`，快速轻扫也能翻页

**需要真机确认**

- 宿主 Canvas `scroll.dx` 的符号约定：我方 `dx > 0 → 下一页`，上游 `dx > 0 → 上一页`。若宿主与 AppKit 同号，滚轮方向需要反过来。
- 宿主 `scroll` 事件是否带 phase / momentum（影响惯性滚动会不会多翻一页）。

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
- **窗口键要如实反映当前源**：只有一个窗口的源（实测 Codex Pro 只返回 `primary_window`，
  且 `limit_window_seconds` 是 604800 而非 18000）在 5H / 7D / 5H 7D 三种模式下结果完全相同，
  这时把键置灰并显示该窗口的真实标签，别让用户点了没反应。
- **不要传 `onClick: undefined`**：宿主会报 `expected a function handler`，
  用 `...(onClick ? { onClick } : {})` 展开。
- **隐藏的源必须留在按键区**：源键要渲染 `ordered()`（全部源）而不是 `visible()`，
  否则隐藏后按键消失、而 `toggleHidden` 又禁止隐藏最后一个可见源，用户就再也放不出来了。
  隐藏的键熄灭显示；设置 → 数据源另有「SHOW ALL」兜底。
- **flyout 失焦即关**：命令行打开的 flyout 会被立刻关掉，别把它当成「面板打不开」的证据；
  用 `/v0/check` 的 panel 截图验证渲染。
- **不要把面板高度喂给点阵加行**：`env.viewport.height` → 加行 → `preferredHeight` 变大 →
  `viewport.height` 再变大，循环膨胀（本仓曾把 `preferredHeight` 从 206 撑到 330）。
  点阵固定 31 行，面板高度只由点阵决定。
