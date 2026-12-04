[English](README.md) | 简体中文

# TokenBar（Metrix.Bar 看板）

在 [Metrix.Bar](https://metrix.bar/) 的菜单栏、看板、刘海屏与桌面小组件中，用一块 **123×31 的圆点 LED 点阵屏**
查看 **Claude Code、Codex、Gemini、Grok** 的订阅限额，以及自定义 **AI 中转站**（sub2api、new-api / one-api、
OpenRouter、通用接口）的额度与余额。视觉复刻 [TokenBar](https://github.com/ChaconLucas/tokenbar)，
所有凭据仅留在本机。

| 看板 | 设置 | 刘海 | 大号小组件 | 菜单栏 |
| :---: | :---: | :---: | :---: | :---: |
| ![看板](docs/panel.png) | ![设置](docs/settings.png) | ![刘海](docs/notch.png) | ![大号小组件](docs/widget-large.png) | ![菜单栏](docs/tray.png) |

## 可以帮你做什么

- **无边框悬浮设备，像 TokenBar 的 Mini 浮窗**：面板以无边框窗口浮在桌面上——拖动机身可移动，
  缩放窗口时点阵等比变粗（点阵恒为 123 列），默认始终置顶（设置 → 始终置顶）。
- **一屏一页，真·点阵显示**：5H / 7D 窗口像 LED 仪表一样从左向右填充，白色点阵的百分比叠在上面，
  右侧独立的暗底面板显示重置倒计时（`3:41`、`6D8H`、`OK`）。已经重置的窗口会自动归零。
- **菜单栏、刘海、小组件全覆盖**：菜单栏是「LED 点阵条 + 百分比」（或一颗 12 点环，超过 85% 会呼吸闪烁），
  刘海两翼是紧凑徽章，展开后每个窗口一行点阵带，小组件有 small / medium / large 三种尺寸。
- **自定义中转站**：在 设置 → 数据源 → 添加中转站 里接入 sub2api、new-api / one-api、OpenRouter 或任意
  `/v1/usage` 接口；只有余额的中转站会走独立的 `BAL` 布局。
- **提醒**：用量到 80%、95% 以及窗口重置时各提醒一次（每个重置周期一次）。
- **外观**：每个 AI 的颜色、文字与计时器颜色、圆点 / 方点、12 档亮度、按用量着色、85% 起变红、
  菜单栏样式、语言。

## 安装与配置

1. 需要 **Metrix.Bar 0.4.0+**。下载 [token-bar.bar](token-bar.bar?raw=1) 并导入 [Metrix.Bar](https://metrix.bar/)。
2. 内置数据源直接复用本机已登录的 AI 工具，无需重复配置：
   - **Claude Code**：自动读取 macOS 钥匙串或 `~/.claude/.credentials.json`（路径可改），也可在设置里粘贴 token；过期会自动刷新。
   - **Codex**：先运行 `codex login`，自动读取 `~/.codex/auth.json`（路径可改）。
   - **Gemini**：运行一次 `gemini` 完成登录，自动读取 `~/.gemini/oauth_creds.json`。
   - **Grok**：运行一次 `grok` 完成登录，自动读取 `~/.grok/auth.json`。
3. **自定义中转站**：设置 → 数据源 → 添加中转站，选择类型、填写地址与 API Key，并按提示确认该域名的网络授权；
   删除中转站时会自动回收不再使用的域名权限。

看板每 5 分钟自动刷新一次；展开看板距上次刷新超过 5 分钟时会自动补拉最新数据。

### 面板操作

- 在屏幕上**拖拽或滚动**切换数据源（也可以点分页点）。
- **点击数据源键**隐藏 / 显示；最后一个可见的数据源不能隐藏。
- **`5H` / `7D` / `5H 7D`** 在短窗口、长窗口与两者同屏之间切换。
- **`SET`** 打开设置（外观 / 数据源 / 提醒 / 关于）。
- **拖动黑色机身**可移动窗口；**缩放窗口**可让点阵变大或变小。

## 隐私与权限

- **凭据仅留在本机**：手动填写的令牌与中转站 API Key 均保存在操作系统钥匙串中；本地 CLI 凭据文件与
  macOS 钥匙串项仅用于查询对应官方用量接口。
- **最小化网络访问**：仅连接 Claude、Codex、Gemini、Grok、OpenRouter 的官方用量接口，以及你主动添加并授权的中转站域名。
- **通知与外部链接**：提醒可关闭；外部页面只在你点击时通过系统浏览器打开。

## 与 TokenBar 的关系

这是视觉复刻，不是移植。点阵字模、网格常量、配色与时间格式取自 TokenBar（MIT）；
用量接口与响应解析取自 [aiusage.bar](https://github.com/miantiao-me/aiusage.bar)（Apache-2.0）。详见 [NOTICE](NOTICE)。

宿主做不到的部分与替代方案写在 [docs/bar-limits.md](docs/bar-limits.md)：
菜单栏只能单色、面板没有独立设置窗口、高度富余时无法加行（改为机身垂直居中）、手机 / 手表 / 硬件屏不在范围内。

## 开发

```sh
pnpm install --ignore-scripts
pnpm build     # src/ → token-bar.bar
pnpm check     # XML、脚本语法、apis 与 permissions 审计、与 src/ 构建一致
pnpm test      # node --test
```

实现说明见 [AGENTS.md](AGENTS.md)，显示数值规格见 [docs/spec-led.md](docs/spec-led.md)。

## 许可证

[Apache-2.0](LICENSE)。TokenBar 是 Lucas Chacon 的独立项目，与 Anthropic、OpenAI、Google、xAI 及任何中转站服务无关。
