// 状态与编排：取数、翻页、显隐、外观设置、视图切换。全部显式字段，没有隐式布尔。
import { loadAllBuiltins, BUILTIN_IDS } from "./api/builtin.js";
import { loadRelay, loadRelayConfigs, readRelayTokens } from "./api/relay.js";
import { errorText } from "./api/http.js";
import { readJSON, writeJSON, readText, writeText } from "./persist.js";
import { invalidate, appLocale } from "./host.js";
import { runAlerts } from "./alerts.js";
import { resolveLang } from "./i18n.js";
import { baseColor, DEFAULT_COLORS } from "./led/theme.js";

const KEYS = {
  hidden: "token-bar:hidden:v1",
  window: "token-bar:window:v1",
  look: "token-bar:look:v1",
};

/** 外观与告警的默认值（TokenBar 的 GERAL 面板）。 */
export const DEFAULT_LOOK = {
  colors: { ...DEFAULT_COLORS },
  round: true,
  glow: 1,
  levelColors: false,
  warnRed: true,
  tray: "both",
  lang: "auto",
  alerts: { t80: true, t95: true, reset: true },
};

const STALE_MS = 5 * 60 * 1000;

const mergeLook = (stored) => ({
  ...DEFAULT_LOOK,
  ...(stored && typeof stored === "object" ? stored : {}),
  colors: { ...DEFAULT_COLORS, ...(stored?.colors ?? {}) },
  alerts: { ...DEFAULT_LOOK.alerts, ...(stored?.alerts ?? {}) },
});

const state = {
  inputs: {},
  providers: [],
  status: "idle", // idle | loading | ready | error
  error: null,
  lastFetch: 0,
  inflight: null,
  page: 0,
  hidden: new Set(readJSON(KEYS.hidden, [])),
  windowMode: readText(KEYS.window, "short"),
  look: mergeLook(readJSON(KEYS.look, null)),
  view: "device", // device | settings
  settingsTab: "general", // general | sources | alerts | about
  relayDraft: null,
  relayMessage: null,
};

export const getState = () => state;

export const syncInputs = (inputs) => {
  if (inputs) state.inputs = inputs;
};

export const isStale = () => state.lastFetch > 0 && Date.now() - state.lastFetch > STALE_MS;

// ---------- 取数 ----------

export const refresh = (env) => {
  if (state.inflight) return state.inflight;
  if (env?.inputs) state.inputs = env.inputs;
  if (!state.providers.length) state.status = "loading";
  state.inflight = (async () => {
    try {
      const relays = loadRelayConfigs();
      const tokens = readRelayTokens();
      const [builtins, relayResults] = await Promise.all([
        loadAllBuiltins({
          claudeCredentials: state.inputs.claudeCredentials,
          codexAuth: state.inputs.codexAuth,
        }),
        Promise.all(relays.map((relay) => loadRelay(relay, tokens[relay.id] ?? ""))),
      ]);
      state.providers = [...builtins, ...relayResults];
      state.status = "ready";
      state.error = null;
      const now = Math.round(Date.now() / 1000);
      runAlerts(state.providers, state.look.alerts, lang(), now);
    } catch (error) {
      state.status = "error";
      state.error = errorText(error);
    } finally {
      state.lastFetch = Date.now();
      state.inflight = null;
      invalidate();
    }
  })();
  return state.inflight;
};

// ---------- 源与分页 ----------

/** 内置源固定顺序在前，其余（中转站）按配置顺序。 */
export const ordered = () => {
  const have = state.providers;
  const builtins = BUILTIN_IDS.map((id) => have.find((p) => p.id === id)).filter(Boolean);
  const rest = have.filter((p) => !BUILTIN_IDS.includes(p.id));
  return [...builtins, ...rest];
};

/** 隐藏列表持久化，所以新出现的源默认可见；全隐藏时回退为全部。 */
export const visible = () => {
  const all = ordered();
  const shown = all.filter((p) => !state.hidden.has(p.id));
  return shown.length ? shown : all;
};

export const current = () => {
  const list = visible();
  if (!list.length) return null;
  state.page = Math.min(Math.max(state.page, 0), list.length - 1);
  return list[state.page];
};

export const setPage = (index) => {
  const list = visible();
  if (!list.length) return;
  state.page = Math.min(Math.max(index, 0), list.length - 1);
  invalidate();
};

/** 键 / 分页点用：循环翻页。 */
export const stepPage = (delta) => {
  const list = visible();
  if (list.length < 2) return;
  state.page = (state.page + delta + list.length) % list.length;
  invalidate();
};

/** 拖拽翻页用：不循环。 */
export const dragPage = (delta) => {
  const list = visible();
  if (list.length < 2) return;
  state.page = Math.min(Math.max(state.page + delta, 0), list.length - 1);
  invalidate();
};

/** 点击 AI 键：亮 → 隐藏（可见数 > 1 才允许），灭 → 显示。 */
export const toggleHidden = (id) => {
  const all = ordered();
  // 先清洗已消失的源（上游 setter 用 all.filter { !newValue.contains }），
  // 否则陈旧 id 会让「还剩几个可见」被低估，提前禁止隐藏
  const known = new Set(all.map((p) => p.id));
  for (const hid of [...state.hidden]) if (!known.has(hid)) state.hidden.delete(hid);
  if (state.hidden.has(id)) state.hidden.delete(id);
  else if (all.length - state.hidden.size > 1) state.hidden.add(id);
  else return;
  writeJSON(KEYS.hidden, [...state.hidden]);
  // 上游不重置 index，靠 index % count 取模；我方保持当前页在可见列表里的相对位置
  state.page = Math.min(state.page, Math.max(0, visible().length - 1));
  invalidate();
};

/** 取消全部隐藏（设置页的「显示全部」）。 */
export const showAllSources = () => {
  if (!state.hidden.size) return;
  state.hidden = new Set();
  writeJSON(KEYS.hidden, []);
  state.page = 0;
  invalidate();
};

/** 当前被隐藏的源 id 列表。 */
export const hiddenIds = () => ordered().filter((p) => state.hidden.has(p.id)).map((p) => p.id);

/** 窗口键：5H → 7D → 5H 7D → 5H。 */
export const cycleWindow = () => {
  state.windowMode = { short: "long", long: "both", both: "short" }[state.windowMode] ?? "both";
  writeText(KEYS.window, state.windowMode);
  invalidate();
};

export const setWindowMode = (mode) => {
  state.windowMode = mode;
  writeText(KEYS.window, mode);
  invalidate();
};

/**
 * 当前页要上屏的窗口：short → 第 1 个；long → 第 2 个（没有就回退第 1 个）；both → 前 2 个。
 * 余额型源返回空数组（走 BAL 布局）。
 */
export const pickWindows = (provider) => {
  if (!provider || provider.balance) return [];
  const ws = provider.windows ?? [];
  if (state.windowMode === "both") return ws.length ? ws.slice(0, 2) : [null];
  if (state.windowMode === "long") return [ws[1] ?? ws[0] ?? null];
  return [ws[0] ?? null];
};

// ---------- 外观 ----------

export const setLook = (patch) => {
  state.look = mergeLook({ ...state.look, ...patch });
  writeJSON(KEYS.look, state.look);
  invalidate();
};

export const setLookColor = (key, value) => setLook({ colors: { ...state.look.colors, [key]: value } });

export const resetLook = () => {
  state.look = mergeLook(null);
  writeJSON(KEYS.look, state.look);
  invalidate();
};

/** 传给 drawPage 的主题。 */
export const theme = () => {
  const { colors, round, glow, levelColors, warnRed } = state.look;
  return { text: colors.text, timer: colors.timer, round, glow, levelColors, warnRed };
};

/** 源的身份色：内置用主题色，中转站可自带颜色，否则按 id 哈希取扩展色。 */
export const providerColor = (provider) => {
  if (DEFAULT_COLORS[provider.id]) return state.look.colors[provider.id] ?? DEFAULT_COLORS[provider.id];
  return provider.color ?? baseColor(provider.id);
};

export const lang = () => resolveLang(appLocale(), state.look.lang);

// ---------- 视图 ----------

export const setView = (view, tab) => {
  state.view = view;
  if (tab) state.settingsTab = tab;
  if (view !== "settings") {
    state.relayDraft = null;
    state.relayMessage = null;
  }
  invalidate();
};

export const setSettingsTab = (tab) => {
  state.settingsTab = tab;
  state.relayDraft = null;
  state.relayMessage = null;
  invalidate();
};

export const startRelayDraft = (relay) => {
  state.relayDraft = relay ? { ...relay } : { id: null, type: "sub2api", name: "", baseUrl: "", path: "", userId: "" };
  state.relayMessage = null;
  invalidate();
};

export const setRelayMessage = (message) => {
  state.relayMessage = message;
  invalidate();
};

export const clearRelayDraft = () => {
  state.relayDraft = null;
  state.relayMessage = null;
  invalidate();
};
