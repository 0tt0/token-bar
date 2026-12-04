# AGENTS.md

给接手这个仓库的 agent / 开发者看的实现说明。使用者文档见 [README](README.md)。

这个 dashboard 是 [TokenBar](https://github.com/ChaconLucas/tokenbar) 的 **视觉复刻**：黑色玻璃机身 + 5×7 圆点 LED 点阵屏，
数据取数沿用 [aiusage.bar](https://github.com/miantiao-me/aiusage.bar) 已验证的接口。

## 架构

```
src/
├─ main.js            Worker 入口：scheduled / render / event；按 $metrix.outputs() 只生成被请求的 surface
├─ store.js           状态与编排：取数、翻页、显隐、外观、视图切换（全部显式字段）
├─ host.js            $metrix 封装：readFile / secret / readCredential / permissions / notify / invalidate …
├─ persist.js         localStorage（memory 兜底，永不存 secret）
├─ alerts.js          80% / 95% / 重置告警状态机（每周期一次）
├─ i18n.js            EN + zh-Hans（点阵屏那层固定英文，不走这里）
├─ brand.js           根图标 + 单色 mark（build.mjs 也要 import，故不碰宿主 API）
├─ api/
│  ├─ model.js        provider / 窗口模型、span → 标签、排序
│  ├─ http.js         带超时的 fetch（正文读取也计入超时）、数值 / 时间归一
│  ├─ builtin.js      Claude / Codex / Gemini / Grok
│  └─ relay.js        sub2api / new-api / one-api / OpenRouter / 通用中转站
├─ led/               纯函数，无宿主依赖，可 node 单测
│  ├─ glyphs.js       5×7 字模（44 原生 + $ , ∞）
│  ├─ grid.js         四值点阵网格
│  ├─ paint.js        Grid → Canvas 命令（含辉光层与预算估算）
│  ├─ page.js         设备屏页面（123×31、68:3:52、单/双窗口、余额型）
│  ├─ time.js         百分比与倒计时口径（含已重置归零）
│  ├─ theme.js        配色、85% 变红、按用量着色、点径
│  ├─ surfaces.js     窄行 / 小组件面板 / 菜单栏 LED 条 / 12 点环
│  └─ svg.js          Grid → 内联 SVG（零长度线段 path 压缩）
└─ ui/
   ├─ kit.js          h() 与原子组件（Led / Key / Dot / Hairline）
   ├─ device.js       机身 + 点阵屏 + 按键区 + 拖拽 / 滚轮翻页；屏宽跟随窗口、机身投影与拖动区
   ├─ settings.js     LED 风格设置视图（外观 / 数据源 / 提醒 / 关于）+ 中转站表单
   ├─ tray.js         菜单栏：LED 条 + %、12 点环、右键菜单
   ├─ notch.js        刘海 compact / minimal / expanded / activity
   └─ widget.js       小组件 small / medium / large
```

依赖方向单向：`ui/* → store → api/* → led/*`；`led/*` 与 `api/*` 不引用任何 UI，`led/*` 不引用宿主。

## 状态机

全部在 `store.js`，都是显式字段。

| 机器 | 字段 | 状态 | 说明 |
| --- | --- | --- | --- |
| fetch | `status` | `idle` / `loading` / `ready` / `error` | `inflight` Promise 去重；失败保留旧快照 |
| page | `page` | 当前可见源下标 | clamp 到可见列表；`stepPage` 循环，`dragPage` 不循环 |
| hidden | `hidden` | 源 id 集合 | 持久化隐藏列表，所以新源默认可见；全隐藏回退全部 |
| window | `windowMode` | `short` / `long` / `both` | 持久化；循环 `5H → 7D → 5H 7D → 5H` |
| view | `view` | `device` / `settings` | 设置页内 `settingsTab` = general / sources / alerts / about |
| relay | `relayDraft` | `null` / 草稿 | 表单编辑中；`relayMessage` 存错误提示 |
| look | `look` | 外观与告警 | 持久化到 `token-bar:look:v1`；`resetLook()` 恢复默认 |

告警状态在 `alerts.js`：窗口状态键 `<provider>|<window>`，阈值键 `<provider>|<window>#<threshold>`，
阈值键的值是它所属的 reset 周期（`resetsAt`）；周期一变，旧记录自动失效。

## 数据来源

| 源 | 凭据 | 接口 |
| --- | --- | --- |
| Claude | secret 覆盖 → `{{ inputs.claudeCredentials }}` → macOS 钥匙串 `Claude Code-credentials`（`{{ user.name }}` / `claude-code-user`） | `https://api.anthropic.com/api/oauth/usage`；过期用 `https://platform.claude.com/v1/oauth/token` 刷新 |
| Codex | `{{ inputs.codexAuth }}`（默认 `~/.codex/auth.json`） | `https://chatgpt.com/backend-api/wham/usage`（带 `ChatGPT-Account-Id`）；`https://auth.openai.com/oauth/token` 刷新 |
| Gemini | `~/.gemini/oauth_creds.json` | `cloudcode-pa.googleapis.com` `loadCodeAssist` + `retrieveUserQuota`（`used = 1 - remainingFraction`） |
| Grok | `~/.grok/auth.json` | `https://cli-chat-proxy.grok.com/v1/billing?format=credits` |
| sub2api | `relayTokens` secret | `GET {base}/v1/usage`（订阅 / 配额 / 速率窗口 / 钱包四种模式） |
| new-api / one-api | 同上 | `GET {base}/api/user/self`（可选 `New-Api-User` 头），回退 `/dashboard/billing/subscription` + `/dashboard/billing/usage`、`/api/usage/token` |
| OpenRouter | 同上 | `GET {base}/api/v1/key`，必要时补 `/api/v1/credits` |
| 通用 | 同上 | `GET {base}{path}`，解析 `remaining` / `quota` / `balance` |

窗口口径：Claude 的 `five_hour` → `5H`、`seven_day` → `7D`（opus / sonnet / oauth_apps 作为附加窗口）；
Codex 的 `primary_window`（18000s）→ `5H`、`secondary_window`（604800s）→ `7D`；
Gemini 按模型一个窗口、按用量降序；Grok 单窗口（周期长度由 period 推导）。
**余额型**（只有余额、没有百分比窗口）→ `provider.balance`，点阵屏走「BAL」布局。

## 依赖策略

**零第三方运行时依赖**：点阵、图标、格式化全部自绘，不从 esm.sh 引任何包
（`build.mjs` 仍保留 `external: ["https://*"]` 的习惯，但当前没有任何远程 import）。
这样 Worker 冷启动不消耗 15s 预算里的模块加载时间。

## 构建与校验

```sh
pnpm install --ignore-scripts   # esbuild 的 postinstall 只做校验，平台二进制已在 optional 依赖里
pnpm build                      # src/ → token-bar.bar
pnpm check                      # XML 良构、CDATA 语法、apis 与 permissions 双向审计、与 src/ 构建一致
pnpm test                       # node --test：LED 核心 27 项 + 数据层 29 项
```

宿主的本地 API（`Settings → Agent → Copy Prompt` 里有地址与 token）：

```sh
# 静态校验
curl -fsS -X POST -H "$AUTH" -H "Content-Type: text/plain" --data-binary @token-bar.bar "$MB/v0/validate"

# 隔离 Worker + fixture + 截图（fixture 见 README 的「验证」一节）
curl -fsS -H "$AUTH" -H "Content-Type: application/json" --data-binary @check.json "$MB/v0/check"
```

`/v0/check` 的 `screenshot.target` 可以是 `panel` / `tray.content` / `notch.compact|minimal|expanded` /
`widget.small|medium|large`；`steps` 里用 `{"action":"invoke","target":{"key":"key-settings"},"handler":"onClick"}`
切到设置视图（按键 key 见 `src/ui/device.js` 与 `src/ui/settings.js`）。

## 宿主能力边界（实测，详见 docs/bar-limits.md）

- **Canvas 预算**：每树 ≤8192 条命令、≤65536 个 path points；`circle` ≈12 points、`rect` ≈4、带圆角 `rect` ≈8。
  123×31 点阵 + 辉光层最坏 ≈56.5k points / 6.4k 命令；`drawPage` 超预算时自动砍辉光层。
- **菜单栏只能单色**：`tray.content` / `tray.iconAnimation` 的内联 SVG 会被模板化，AI 颜色不可见。
- **小组件不支持 Canvas / tw / 回调**：点阵走 `Image` + data URI 的多色 SVG。
- **2 MiB 渲染树上限**：SVG 用零长度线段 + `stroke-linecap: round` 的 path 压缩（每点约 14 字节），
  并用 `$metrix.outputs()` 只生成被请求的 surface。
- **`tw` 不支持 `uppercase` / `brightness-*` / `active:scale-*`**：未知工具类会让 render 直接失败。
- **`Button` 不接受 `title` / `tooltip`**；小组件 `Text` 不接受 `letterSpacing` / `textAlign`。
- **`linearGradient` 会盖住 `background`**：机身用不透明 stops。
- **Canvas `onFrame` 的 `input.events`** 提供 pointer / scroll，可做拖拽与滚轮翻页；
  `/v0/check` 无法模拟指针输入，这部分只能真机验证（等价入口：分页点、源键）。
- **动态网络授权**（`$metrix.permissions.request`）必须在同步的用户激活内调用：只在「保存中转站」的
  按钮 `onClick` 里申请，不在 `scheduled` / `render` 里调。
- **无边框悬浮窗口**：`open-mode="window"` + `window-style="frameless"` + `material="transparent"`；
  机身自带 `shadow`，`dragWindow: true` 标拖动区，屏宽跟随 `env.viewport.width`（窗口拉宽点阵变粗）。
  两个坑：`setAlwaysOnTop` 只能在 `lifecycle/start` 调一次（它在 `event("panel")` 里会重建并关掉窗口）；
  不要把 `env.viewport.height` 喂给点阵加行（会与 `preferredHeight` 循环膨胀）。

## 与 TokenBar 的差异（技术原因）

| | TokenBar | 本看板 | 原因 |
| --- | --- | --- | --- |
| 取数 | statusline 副本、`~/.codex/sessions`、各连接器 | 官方用量 API + 本机登录态 | 宿主没有 shell / 进程能力 |
| 菜单栏 | 彩色 LED 条 + 彩色 % | 单色点阵 + 系统字体 % | 宿主把 tray SVG 模板化 |
| 设置 | 独立窗口四页（含配对 / 服务器 / 本地 API / Webhook） | 面板内 LED 视图（外观 / 数据源 / 提醒 / 关于） | 宿主没有独立设置窗口；配对与服务器能力不存在 |
| 余额型源 | 无 | 「BAL」布局（不填充 + 金额 + `--:--`） | 中转站多为余额而非百分比窗口 |
| 拖拽跟手 | 页面随手指偏移 | 松手时判定翻页 | 每帧重绘 3.8k–6.4k 条命令代价过高 |
| 高度富余时加行 | `rows = max(31, h/dot)` | 固定 31 行 + 机身垂直居中 | 加行必然超出 Canvas 的 path points 预算 |
| ⌘⌃F 全屏 | 原生全屏 | 宿主窗口自带（`$metrix.panel.setFullScreen`） | — |
| 锁屏配件 / Watch / 手机 / 硬件屏 | 有 | 无 | 宿主只有 tray / panel / notch / widget |
| 多语言 | PT / EN | EN / zh-Hans | 跟随宿主 `app.locale` |

## 截图

`docs/` 里的图都由宿主本地 API 真实渲染（fixture 数据，无真实凭据）：

```sh
# 面板（536×236）
POST /v0/check {"source": "...", "scheduled": true, "screenshot": {"theme":"dark","width":536,"height":236,"scale":2}}

# 设置视图：steps 里 invoke key-settings 的 onClick，再 render
# 刘海 / 小组件 / 菜单栏：screenshot.target 换成 notch.expanded / widget.medium / tray.content
```

面板内容高度按需自适应（`devicePanel()` 返回 `preferredHeight`），截图高度按 `preferredHeight` 给。
