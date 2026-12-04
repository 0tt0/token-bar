# TokenBar for Metrix.Bar

[English](README.md) | 简体中文

A [Metrix.Bar](https://metrix.bar/) dashboard that replicates the [TokenBar](https://github.com/ChaconLucas/tokenbar) LED dot-matrix device: **Claude Code, Codex, Gemini, Grok** subscription limits and **custom AI relays** on a black glass body with a 123×31 dot-matrix display — in the menu bar, the panel, the screen notch and desktop widgets. Your credentials never leave your machine.

| Panel | Settings | Notch | Large widget | Menu bar |
| :---: | :---: | :---: | :---: | :---: |
| ![Panel](docs/panel.webp) | ![Settings](docs/settings.webp) | ![Notch](docs/notch.webp) | ![Large widget](docs/widget-large.webp) | ![Menu bar](docs/tray.webp) |

## Install and set up

1. Needs **Metrix.Bar 0.4.0 or newer**. Download [token-bar.bar](token-bar.bar?raw=1) and import it into [Metrix.Bar](https://metrix.bar/).
2. The built-in sources reuse the logins you already have — no extra configuration:
   - **Claude Code** — reads the macOS Keychain item or `~/.claude/.credentials.json` (path configurable), or paste a token in Settings. Expired tokens are refreshed automatically.
   - **Codex** — run `codex login` once; reads `~/.codex/auth.json` (path configurable).
   - **Gemini** — run `gemini` once to sign in; reads `~/.gemini/oauth_creds.json`.
   - **Grok** — run `grok` once to sign in; reads `~/.grok/auth.json`.
3. **Custom relays** — Settings → SOURCES → ADD RELAY: pick sub2api, new-api / one-api, OpenRouter or a generic `/v1/usage` endpoint, paste the address and API key, and confirm the network permission for that host. Removing a relay revokes the permission again.

The panel refreshes every 5 minutes, and again when you come back to it after a while.

## What it does

- **A real dot-matrix display, one page per source.** 5H and 7D windows fill from the left like an LED gauge, the percentage sits on top in white dots, and a separate dark panel counts down to the reset (`3:41`, `6D8H`, `OK`). Windows that have already reset drop to 0% on their own.
- **A black glass body.** Rounded corners, a hairline and its own drop shadow, with the dots staying 123 columns wide at any panel width.
- **Everywhere the host can show it.** LED bars plus percentage in the menu bar (or a 12-dot ring that breathes past 85%), a compact badge on both sides of the notch, an expanded notch with one dot-matrix row per window, and small / medium / large widgets.
- **Relays with a balance** get their own `BAL` layout instead of reset countdowns.
- **Alerts** at 80% and 95%, and when a window resets — once per reset cycle.
- **Appearance** — a colour per AI, text and timer colours, round or square dots, 12-step brightness, colour-by-usage, red from 85%, menu bar style, interface language.

## Using the panel

- **Swipe or scroll** on the display to change source (or click a page dot).
- **Click a source key** to hide or show it; the last visible source cannot be hidden.
- **`5H` / `7D` / `5H 7D`** switches between the short window, the long window and both.
- **`SET`** opens settings (appearance, sources, alerts, about).

## Privacy

- **Credentials never leave your machine.** Pasted tokens and relay API keys live in the OS credential store; local CLI credential files and the Keychain item are only used to query the matching vendor's own usage endpoint.
- **Minimal network access.** Only the official usage endpoints of Claude, Codex, Gemini, Grok and OpenRouter, plus the relay hosts you add and authorise yourself.
- **Notifications and links are opt-in.** Alerts can be turned off; external pages open only when you click them.

## Good to know

- The menu bar is single-colour, so the dot-matrix body only exists inside the panel, notch and widgets — the menu bar gets LED bars or the ring instead.
- Only the 5H and 7D windows the vendor reports are shown; extra height cannot add more dot rows.
- Phones, watches and hardware displays are out of scope.
- What the host cannot do, and what this dashboard does instead, is listed in [AGENTS.md](AGENTS.md) and [docs/bar-limits.md](docs/bar-limits.md).

## Relationship to TokenBar

This is a visual replica, not a port. The dot-matrix font, grid constants, colours and time formatting come from [TokenBar](https://github.com/ChaconLucas/tokenbar) (MIT); the usage endpoints and response parsing come from [aiusage.bar](https://github.com/miantiao-me/aiusage.bar) (Apache-2.0). See [NOTICE](NOTICE).

[Apache-2.0](LICENSE). TokenBar is an independent project by Lucas Chacon. This dashboard is not affiliated with Anthropic, OpenAI, Google, xAI or the makers of any relay service.
