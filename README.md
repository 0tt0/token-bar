# TokenBar for Metrix.Bar

[English](README.md) | 简体中文

A [Metrix.Bar](https://metrix.bar/) dashboard that replicates the [TokenBar](https://github.com/ChaconLucas/tokenbar)
LED dot-matrix device: **Claude Code, Codex, Gemini, Grok** subscription limits and **custom AI relays**
(sub2api, new-api / one-api, OpenRouter, generic) on a black glass body with a 123×31 dot-matrix display,
in the menu bar, panel, screen notch and desktop widgets. All credentials stay on your machine.

| Panel | Settings | Notch | Large widget | Menu bar |
| :---: | :---: | :---: | :---: | :---: |
| ![Panel](docs/panel.png) | ![Settings](docs/settings.png) | ![Notch](docs/notch.png) | ![Large widget](docs/widget-large.png) | ![Menu bar](docs/tray.png) |

## What it does

- **A frameless floating device, like TokenBar's Mini.** The panel opens as a borderless window that floats
  on the desktop: drag the body to move it, resize it and the dot matrix grows with it (the dots are always
  123 columns wide), and it stays on top by default (Settings → ALWAYS ON TOP).
- **One page per source, on a real dot-matrix display.** 5H / 7D windows fill from the left like an LED
  gauge, the percentage sits on top in white dots, and a separate dark panel counts down to the reset
  (`3:41`, `6D8H`, `OK`). Windows that have already reset drop to 0% on their own.
- **Everything the menu bar, notch and widgets can show.** LED bars + percentage in the menu bar
  (or a 12-dot ring that breathes past 85%), a compact badge on both sides of the notch, an expanded
  notch with one dot-matrix row per window, and small / medium / large widgets.
- **Custom relays.** Add sub2api, new-api / one-api, OpenRouter or any generic `/v1/usage` endpoint from
  Settings → SOURCES → ADD RELAY. Relay-only balances get their own `BAL` layout.
- **Alerts** at 80% and 95% and when a window resets — once per reset cycle.
- **Appearance.** A colour per AI, text and timer colours, round or square dots, 12-step brightness,
  colour-by-usage, red from 85%, menu bar style, language.

## Install and set up

1. Needs **Metrix.Bar 0.4.0+**. Download [token-bar.bar](token-bar.bar?raw=1) and import it into
   [Metrix.Bar](https://metrix.bar/).
2. Built-in sources reuse the logins you already have — no extra configuration:
   - **Claude Code**: reads the macOS Keychain item or `~/.claude/.credentials.json` (path configurable),
     or paste a token in Settings. Expired tokens are refreshed automatically.
   - **Codex**: run `codex login` once; reads `~/.codex/auth.json` (path configurable).
   - **Gemini**: run `gemini` once to sign in; reads `~/.gemini/oauth_creds.json`.
   - **Grok**: run `grok` once to sign in; reads `~/.grok/auth.json`.
3. **Custom relays**: Settings → SOURCES → ADD RELAY, pick a type, paste the address and API key, and
   confirm the network permission for that host. Removing a relay revokes the permission again.

The panel refreshes every 5 minutes, and refreshes on demand when you open it after a while.

### Using the panel

- **Swipe or scroll** on the display to change source (or click a page dot).
- **Click a source key** to hide or show it; the last visible source cannot be hidden.
- **`5H` / `7D` / `5H 7D`** switches between the short window, the long window and both.
- **`SET`** opens settings (appearance, sources, alerts, about).
- **Drag the black body** to move the window; **resize** it to make the dots bigger or smaller.

## Privacy and permissions

- **Credentials never leave your machine.** Manually pasted tokens and relay API keys live in the OS
  credential store; local CLI credential files and the macOS Keychain item are only used to query the
  matching official usage endpoint.
- **Minimal network access.** Only the official usage endpoints of Claude, Codex, Gemini, Grok and
  OpenRouter, plus the relay hosts you add and authorise yourself.
- **Notifications and links.** Alerts are optional; external pages open only when you click them.

## Relationship to TokenBar

This is a visual replica, not a port. The dot-matrix font, grid constants, colours and time formatting
come from TokenBar (MIT); the usage endpoints and response parsing come from
[aiusage.bar](https://github.com/miantiao-me/aiusage.bar) (Apache-2.0). See [NOTICE](NOTICE).

What the host cannot do, and what we do instead, is documented in
[docs/bar-limits.md](docs/bar-limits.md) — the short version: the menu bar is single-colour, the panel
has no separate settings window, extra height cannot add dot rows (so the body centres vertically
instead), and phones / watches / hardware displays are out of scope.

## Development

```sh
pnpm install --ignore-scripts
pnpm build     # src/ → token-bar.bar
pnpm check     # XML, script syntax, apis & permissions audit, build reproducibility
pnpm test      # node --test
```

Implementation notes live in [AGENTS.md](AGENTS.md); the numeric display spec is
[docs/spec-led.md](docs/spec-led.md).

## License

[Apache-2.0](LICENSE). TokenBar is an independent project by Lucas Chacon and is not affiliated with
Anthropic, OpenAI, Google, xAI or the makers of any relay service.
