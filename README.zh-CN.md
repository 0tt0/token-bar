[English](README.md) | **简体中文**

# TokenBar（Metrix.Bar 看板）

在 [Metrix.Bar](https://metrix.bar/) 的菜单栏、看板、刘海屏与桌面小组件中，用一块 **123×31 的圆点 LED 点阵屏**查看 **Claude Code、Codex、Gemini、Grok** 的订阅限额，以及自定义 **AI 中转站**（sub2api、new-api / one-api、OpenRouter、通用接口）的额度。视觉复刻 [TokenBar](https://github.com/ChaconLucas/tokenbar) 的黑色玻璃机身。凭据始终留在你自己的机器上。

| 看板 | 设置 | 刘海 | 大号小组件 | 菜单栏 |
| :---: | :---: | :---: | :---: | :---: |
| ![看板](docs/panel.webp) | ![设置](docs/settings.webp) | ![刘海](docs/notch.webp) | ![大号小组件](docs/widget-large.webp) | ![菜单栏](docs/tray.webp) |

## 安装与配置

1. 需要 **Metrix.Bar 0.4.0 或更新版本**。下载 [token-bar.bar](token-bar.bar?raw=1)，导入 [Metrix.Bar](https://metrix.bar/)。
2. 内置数据源直接复用你已有的登录，不用额外配置：
   - **Claude Code**——读取 macOS 钥匙串条目或 `~/.claude/.credentials.json`（路径可改），也可以在设置里粘一个 token。过期会自动刷新。
   - **Codex**——先跑一次 `codex login`；读取 `~/.codex/auth.json`（路径可改）。
   - **Gemini**——先跑一次 `gemini` 登录；读取 `~/.gemini/oauth_creds.json`。
   - **Grok**——先跑一次 `grok` 登录；读取 `~/.grok/auth.json`。
3. **自定义中转站**——设置 → SOURCES → ADD RELAY：选类型（sub2api、new-api / one-api、OpenRouter 或通用 `/v1/usage`），填地址和 API Key，并确认该主机的网络权限。删除中转站会同时收回权限。

看板每 5 分钟刷新一次；隔一段时间重新打开时也会立刻刷新。

## 能做什么

- **真点阵屏，一个源一页。** 5H / 7D 窗口像 LED 电量条一样从左往右填充，百分比用白点压在屏上，另有一块深色小屏倒计时到重置（`3:41`、`6D8H`、`OK`）。已经重置过的窗口会自己归零。
- **黑色玻璃机身。** 自带圆角、细描边和投影，面板多宽点阵都保持 123 列。
- **宿主能显示的地方都有。** 菜单栏是 LED 条加百分比（超过 85% 换成一颗会呼吸的 12 点环），刘海两侧是紧凑徽标，展开的刘海每个窗口一行点阵，另有小 / 中 / 大三档小组件。
- **带余额的中转站**用 `BAL` 布局，不显示重置倒计时。
- **提醒**——80%、95% 以及窗口重置时各提醒一次，每个重置周期只提醒一次。
- **外观**——每个 AI 一种颜色、文字与倒计时颜色、圆点或方点、12 级亮度、按用量变色、85% 起转红、菜单栏样式、界面语言。

## 看板操作

- 在屏上**滑动或滚动**切换数据源（也可以点页码圆点）。
- **点源名键**可以隐藏或显示该源；最后一个可见源不能被隐藏。
- **`5H` / `7D` / `5H 7D`** 在短窗口、长窗口和两者之间切换。
- **`SET`** 打开设置（外观、数据源、提醒、关于）。

## 隐私

- **凭据不离开本机。** 手动粘贴的 token 与中转站 API Key 存在系统凭据存储里；本地的 CLI 凭据文件与钥匙串条目只用于查询对应厂商的用量接口。
- **网络访问最小化。** 只访问 Claude、Codex、Gemini、Grok、OpenRouter 的官方用量接口，以及你自己添加并授权的中转站主机。
- **通知与外部链接都需你主动触发。** 提醒可以关掉；外部页面只有你点击时才打开。

## 注意事项

- 菜单栏是单色的，所以点阵机身只出现在看板、刘海和小组件里——菜单栏用 LED 条或点环代替。
- 只显示厂商真的上报了 5H / 7D 窗口的源；面板再加高也加不出更多点阵行。
- 手机、手表和硬件屏不在支持范围内。
- 宿主做不到的完整清单与替代方案见 [AGENTS.md](AGENTS.md) 与 [docs/bar-limits.md](docs/bar-limits.md)。

## 与 TokenBar 的关系

这是视觉复刻，不是移植。点阵字体、网格常量、配色与时间格式来自 [TokenBar](https://github.com/ChaconLucas/tokenbar)（MIT）；用量接口与响应解析来自 [aiusage.bar](https://github.com/miantiao-me/aiusage.bar)（Apache-2.0）。详见 [NOTICE](NOTICE)。

[Apache-2.0](LICENSE)。TokenBar 是 Lucas Chacon 的独立项目；本看板与 Anthropic、OpenAI、Google、xAI 及任何中转站服务商均无关联。
