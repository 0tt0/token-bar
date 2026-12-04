// 英文文案。点阵屏上的字受字模限制（只有大写 A–Z / 数字 / 少量符号），所以那一层也固定英文。
const en = {
  "app.name": "TokenBar",
  "device.noData": "No data yet",
  "device.settings": "Settings",
  "device.refresh": "Refresh",
  "menu.device": "Device",
  "device.back": "Back",
  "device.noSources": "No sources connected",
  "settings.title": "SETTINGS",
  "settings.general": "GENERAL",
  "settings.sources": "SOURCES",
  "settings.alerts": "ALERTS",
  "settings.about": "ABOUT",
  "look.claude": "CLAUDE",
  "look.codex": "CODEX",
  "look.text": "TEXT",
  "look.timer": "TIMER",
  "look.dots": "DOTS",
  "look.round": "ROUND",
  "look.square": "SQUARE",
  "look.brightness": "BRIGHTNESS",
  "look.levelColors": "COLOR BY USAGE",
  "look.warnRed": "RED FROM 85%",
  "look.window": "WINDOWS",
  "look.tray": "MENU BAR",
  "look.trayBar": "BARS",
  "look.trayRing": "RING",
  "look.trayBoth": "BOTH",
  "look.reset": "RESET",
  "alerts.t80": "AT 80%",
  "alerts.t95": "AT 95%",
  "alerts.reset": "ON RESET",
  "alerts.body80": "Passed 80% of the limit.",
  "alerts.body95": "Almost at the limit.",
  "alerts.resetTitle": "{0} {1} freed",
  "alerts.resetBody": "The limit reset.",
  "source.ok": "Connected",
  "source.missing": "Not signed in",
  "source.error": "Error",
  "source.loading": "Loading",
  "source.plan": "Plan",
  "source.open": "OPEN",
  "source.credentials": "CREDENTIALS",
  "source.hint": "HINT",
  "source.windows": "WINDOWS",
  "source.extras": "DETAILS",
  "relay.add": "ADD RELAY",
  "relay.edit": "EDIT RELAY",
  "relay.delete": "DELETE",
  "relay.save": "SAVE",
  "relay.cancel": "CANCEL",
  "relay.type": "TYPE",
  "relay.name": "NAME",
  "relay.url": "ADDRESS",
  "relay.path": "PATH",
  "relay.userId": "USER ID",
  "relay.key": "API KEY",
  "relay.namePlaceholder": "auto-detect",
  "relay.urlPlaceholder": "https://your-relay.example",
  "relay.pathPlaceholder": "default",
  "relay.userIdPlaceholder": "new-api only",
  "relay.keyPlaceholder": "sk-...",
  "relay.empty": "No relays yet",
  "sources.hidden": "{0} source(s) hidden",
  "relay.saved": "Saved",
  "relay.deleted": "Deleted",
  "relay.needUrl": "Address is required",
  "relay.needKey": "API key is required",
  "relay.permission": "Network access to {0} is required",
  "relay.permissionDenied": "Network access was declined",
  "about.version": "VERSION",
  "about.license": "LICENSE",
  "about.design": "Design after TokenBar by Lucas Chacon",
  "about.data": "Usage endpoints after aiusage.bar",
  "error.fetch": "Failed to refresh",
  "error.stale": "Stale",
};

const DICTS = { en };

/** 宿主语言 → 我们的两种语言。 */
/** 只支持英文：点阵字模只有大写 A–Z / 数字，UI 文案也没有多语言需求。 */
export const resolveLang = () => "en";

export const t = (key, lang = "en", ...args) => {
  const dict = DICTS[lang] ?? en;
  let text = dict[key] ?? en[key] ?? key;
  args.forEach((value, i) => {
    text = text.replace(`{${i}}`, String(value));
  });
  return text;
};
