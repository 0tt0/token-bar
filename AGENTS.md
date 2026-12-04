# AGENTS.md

给接手这个仓库的 agent / 开发者看的实现说明。使用者文档见 [README](README.md)。

这个 dashboard 是 [TokenBar](https://github.com/ChaconLucas/tokenbar) 的 **视觉复刻**：黑色玻璃机身 + 5×7 圆点 LED 点阵屏，
数据取数沿用 [aiusage.bar](https://github.com/miantiao-me/aiusage.bar) 已验证的接口。

## 架构

```
src/
├─ main.js            Worker 入口：scheduled / render / event；按 $metrix.outputs() 只生成被请求的 surface
├─ store.js           状态与编排：取数、分页、显隐、外观、视图（全部显式字段 + 派生函数）
├─ relay-actions.js   中转站增删改（持久化 + 动态网络授权），返回 {ok, error}，不碰 UI
├─ host.js            $metrix 封装：readFile / secret / readCredential / permissions / notify / invalidate …
├─ persist.js         localStorage（Node 下退内存 Map，永不存 secret）
├─ alerts.js          80% / 95% / 重置告警（armed + 周期容差，每周期一次）
├─ i18n.js            英文文案（只支持英文）
├─ brand.js           根图标（build.mjs 也要 import，故不碰宿主 API）
├─ api/
│  ├─ model.js        provider / 窗口模型、span → 标签、排序
│  ├─ http.js         带超时的 fetch、JSON 归一、数值/时间解析（都用 es-toolkit 的 clamp）
│  ├─ builtin/        meta.js（id/名称/路径/提示）+ claude / codex / gemini / grok 各一个文件 + index 装载器
│  └─ relay/          config.js（元数据/归一/持久化）+ parse.js（四种响应）+ fetch.js（取数）+ index
├─ led/               纯函数，无宿主依赖，可 node 单测
│  ├─ glyphs.js       5×7 字模（44 原生 + $ , ∞），带变音符号折叠
│  ├─ grid.js         四值点阵网格
│  ├─ paint.js        Grid → Canvas 命令（含辉光层与预算估算）
│  ├─ page.js         设备屏页面（123×31、68:3:52、单/双窗口、余额型）
│  ├─ time.js         百分比与倒计时口径（含已重置归零）
│  ├─ theme.js        配色、85% 变红、按用量着色、点径、UI 强调色
│  ├─ surfaces.js     窄行 / 小组件面板 / 菜单栏 LED 条 / 12 点环
│  └─ svg.js          Grid → 内联 SVG（零长度线段 path 压缩）
└─ ui/
   ├─ kit.js          h() 与原子组件（Led / Key / Dot / Hairline）
   ├─ chrome.js       机身外壳（device 与 settings 共用：圆角、渐变描边、投影、内边距）
   ├─ controls.js     LED 风格控件（Switch / Swatches / Brightness / Choice / Field / SectionTitle）
   ├─ device.js       机身 + 点阵屏 + 按键区 + 拖拽/滚轮翻页
   ├─ settings.js     设置四页（外观 / 数据源 / 提醒 / 关于）+ 中转站表单
   ├─ tray.js         菜单栏：LED 条 + %、12 点环、右键菜单
   ├─ notch.js        刘海 compact / minimal / expanded / activity
   └─ widget.js       小组件 small / medium / large
```

依赖方向单向：`ui/* → store → api/* → led/*`；`led/*` 与 `api/*` 不引用任何 UI，`led/*` 不引用宿主。

## 状态机

全部在 `store.js`，都是显式字段；能派生的一律派生，避免两处真相。

| 机器 | 字段 / 函数 | 状态 | 说明 |
| --- | --- | --- | --- |
| fetch | `inflight` | `null` / Promise | 去重；`isStale()` 判定 5 分钟。**没有** `status` 字段：各源的成败落在 `provider.status` 上，全局失败保留旧快照即可 |
| page | `page` + `goPage(target, {wrap})` | 下标 | 一个函数覆盖两种走法：`setPage`/`dragPage` = clamp，`stepPage`（滚轮）= wrap。少于 2 页不动 |
| hidden | `hidden` Set | 源 id 集合 | 持久化，新源默认可见；全隐藏回退全部；切显隐前清洗陈旧 id；`activeProviders()` 派生可用源 |
| window | `windowMode` | `short` / `long` / `both` | 持久化；循环 `5H → 7D → 5H 7D → 5H` |
| view | `view` | `device` / `settings` | 设置页内 `settingsTab` = general / sources / alerts / about |
| relay 表单 | `relayDraft` | `null` / 草稿 | `null` 显示列表，有值显示表单 |
| relay 提示 | `relayMessage` | `null` / `{kind, text}` | **`kind` 显式**（`error` 红 / `ok` 绿），不再靠字符串内容猜 |
| look | `look` | 外观与告警 | 持久化到 `token-bar:look:v1`；`resetLook()` 恢复默认 |

Canvas 帧输入在 `ui/device.js`，同样是三个独立小状态机：`drag`（按下横坐标）、
`wheel`（累计位移 + 锁定时间）、`tick`（上次重绘的整秒）。

告警状态在 `alerts.js`：窗口状态键 `<provider>|<window>`（`{cycle, lastPct}`），
阈值键 `<provider>|<window>#<threshold>`（值为所属周期），`#reset` 键存 armed 周期。
记录只增不删、按 40 天淘汰，`resetsAt` 抖动 300s 内视为同一周期。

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
Gemini 按 family 聚合（PRO / FL / LT，每族取最紧的桶）；Grok 单窗口（周期长度由 period 推导）。
**余额型**（只有余额、没有百分比窗口）→ `provider.balance`，点阵屏走「BAL」布局。

## 依赖策略

**允许 npm 依赖，但必须由 esbuild 在构建期内联**——`import x from "some-lib"`（走 node_modules），
**禁止** `import x from "https://esm.sh/..."`。

理由（同一份 dashboard 用 `Metrix.Bar check -scheduled` 实测）：

| 引入方式 | 冷启动 | 结论 |
| --- | --- | --- |
| 零依赖（基线） | **0.09 s** | — |
| esm.sh 单模块（destr） | 1.07 s | 每个远程模块 +≈1 s |
| esm.sh 单模块（pretty-bytes） | 1.22 s | 同上 |
| esm.sh 单模块（ufo） | 1.66 s | 同上 |
| esm.sh `es-toolkit`（barrel ≈200 个子模块） | **15 s 超时失败** | 直接爆 hook 预算 |
| esbuild 内联 `es-toolkit`（7 个函数，minify） | +1.1 KiB 产物 | 运行时零成本 |

Worker 的 15 s 预算是**按模块数**消耗的（每个远程 import 一次 HTTPS），不是按包体。
所以按需引入的库一律进 devDependencies 让 esbuild tree-shake 内联。

当前唯一的运行时依赖是 **es-toolkit**（`clamp` / 数值与集合工具），内联后只占约 1 KiB。

以下包经评估**不引入**：

| 包 | 不引入的原因 |
| --- | --- |
| `date-fns` / `dayjs` | 只需要「秒 → `6D8H` / `3:41`」这一种格式化，`led/time.js` 十几行就够；时区差异与本项目无关 |
| `pretty-bytes` | 不展示字节数（Token 单位是 K/M/B） |
| `file-saver` | 没有 DOM，也不下载文件 |
| `ofetch` | 需要保证「读完 body 立刻释放宿主 4 并发槽位」，ofetch 的 retry/默认头都不合适 |
| `zod` | API 结构简单，`asNumber` / `asText` / `asSeconds` 已是实际校验，zod 的错误信息还要再翻译一遍 |
| `ohash` | 身份色哈希必须与 TokenBar 的 djb2（Int64 回绕）逐位一致，换算法会让 gemini/grok 变色 |
| `usehooks` | 不是 React 项目 |
| `ufo` | 只需要「去掉凭据与查询串、保留 origin + path」，`normalizeRelayUrl` 已包含 http 判定与 type 默认值 |

## 构建与校验

```sh
pnpm install --ignore-scripts   # esbuild 的 postinstall 只做校验，平台二进制已在 optional 依赖里
pnpm build                      # src/ → token-bar.bar
pnpm check                      # XML 良构、CDATA 语法、apis 与 permissions 双向审计、与 src/ 构建一致
pnpm test                       # node --test：LED 27 + 数据层 35 + 内置源冒烟 3 + widget 字节预算 3
```

- `pnpm-workspace.yaml` 的 `allowBuilds: esbuild` 是 pnpm 12 的构建脚本授权；`package.json` 里的 `pnpm.onlyBuiltDependencies` 在 pnpm 12 已被忽略（实测打 WARN），不要再往 package.json 里加。

宿主的本地 API（`Settings → Agent → Copy Prompt` 里有地址与 token）：

```sh
# 静态校验
curl -fsS -X POST -H "$AUTH" -H "Content-Type: text/plain" --data-binary @token-bar.bar "$MB/v0/validate"

# 隔离 Worker + fixture + 截图（fixture 见本文件「截图」一节）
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
- **透明材质**：`material="transparent"`（配合 `open-mode="flyout"`）会移除宿主的填充 / 边框 / 阴影，
  机身自己画圆角、描边与 `shadow`。flyout 是 popover，**失焦即关**，命令行打开会被立刻关掉——
  渲染正确性用 `/v0/check` 的 panel 截图验证。
- **不要把面板高度喂给点阵加行**：`env.viewport.height` → 加行 → `preferredHeight` 变大 → 循环膨胀。

## 与 TokenBar 的差异（技术原因）

| | TokenBar | 本看板 | 原因 |
| --- | --- | --- | --- |
| 取数 | statusline 副本、`~/.codex/sessions`、各连接器 | 官方用量 API + 本机登录态 | 宿主没有 shell / 进程能力 |
| 菜单栏 | 彩色 LED 条 + 彩色 % | 单色点阵 + 系统字体 % | 宿主把 tray SVG 模板化 |
| 设置 | 独立窗口四页（含配对 / 服务器 / 本地 API / Webhook） | 面板内 LED 视图（外观 / 数据源 / 提醒 / 关于）；刘海展开态不放设置入口 | 宿主没有独立设置窗口；刘海标题栏已提供「打开完整面板」 |
| 余额型源 | 无 | 「BAL」布局（不填充 + 金额 + `--:--`） | 中转站多为余额而非百分比窗口 |
| 拖拽跟手 | 页面随手指偏移 | 松手时判定翻页 | 每帧重绘 3.8k–6.4k 条命令代价过高 |
| 高度富余时加行 | `rows = max(31, h/dot)` | 固定 31 行 | 加行必然超出 Canvas 的 path points 预算 |
| 独立无边框设备窗口 / 置顶 Mini 浮窗 | 有（可拖动、⌘± 缩放、跨全屏 app） | 菜单栏 flyout + 透明材质 | 用户明确不要独立窗口 |
| 锁屏配件 / Watch / 手机 / 硬件屏 | 有 | 无 | 宿主只有 tray / panel / notch / widget |
| 多语言 | PT / EN | 只支持英文 | 点阵字模只有大写 A–Z / 数字，UI 文案也无多语言需求 |

## 截图

`docs/` 里的图都由宿主本地 API 真实渲染（fixture 数据，无真实凭据）：

```sh
# 面板（536×236）
POST /v0/check {"source": "...", "scheduled": true, "screenshot": {"theme":"dark","width":536,"height":236,"scale":2}}

# 设置视图：steps 里 invoke key-settings 的 onClick，再 render
# 刘海 / 小组件 / 菜单栏：screenshot.target 换成 notch.expanded / widget.medium / tray.content
```

面板内容高度按需自适应（`devicePanel()` 返回 `preferredHeight`），截图高度按 `preferredHeight` 给。
