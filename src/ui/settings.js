// 设置视图：复刻 TokenBar 的 GERAL / IAS / APARELHOS / SERVIDOR 四页结构，
// 去掉宿主做不到的配对与服务器页，保留外观、数据源、提醒三页 + 关于。
import { h, Box, Row, Column, Text, Key, Led, Spacer, Hairline } from "./kit.js";
import { SWATCHES } from "../led/theme.js";
import { usedNow, timeLeft, percentText } from "../led/time.js";
import { t } from "../i18n.js";
import { RELAY_META, RELAY_TYPES, loadRelayConfigs, saveRelayConfigs, readRelayTokens, writeRelayTokens, normalizeRelayUrl, normalizeRelayPath, newRelayId, detectRelaySiteName, relayDisplayName, STATIC_ORIGINS } from "../api/relay.js";
import { BUILTIN_IDS } from "../api/builtin.js";
import { requestNetwork, revokeNetwork, openURL, invalidate } from "../host.js";
import {
  getState, lang, setLook, setLookColor, resetLook, setSettingsTab, setView,
  startRelayDraft, clearRelayDraft, setRelayMessage, refresh, providerColor,
  showAllSources, hiddenIds,
} from "../store.js";
import { PANEL_WIDTH } from "./device.js";

const OUTER = 10;
const BODY = 12;
const TABS = ["general", "sources", "alerts", "about"];

// ---------- 原子控件 ----------

const Label = (text) =>
  Text({ text: String(text).toUpperCase(), fontSize: 11, fontWeight: 600, letterSpacing: 0.6, tw: "text-[#ffffffb3]", shrink: 0 });

/** LED 开关：40×20 胶囊 + 12pt 旋钮（TokenBar 的 LEDSwitch）。 */
const Switch = ({ on, onClick, disabled = false, accent = "#38ff6b" }) =>
  Box(
    {
      width: 40,
      height: 20,
      radius: 10,
      shrink: 0,
      background: on ? `${accent}33` : "#ffffff14",
      borderWidth: 1,
      borderColor: on ? `${accent}99` : "#ffffff33",
      onClick,
      disabled,
    },
    Box({ absolute: true, left: on ? 24 : 4, top: 3, width: 12, height: 12, radius: 6, background: on ? accent : "#ffffff80" }),
  );

/** 7 色预设色板，选中加 2px 白环。 */
const Swatches = ({ value, onPick }) =>
  Row(
    { tw: "gap-[8px] items-center" },
    SWATCHES.map((color) =>
      Box(
        {
          width: 20,
          height: 20,
          radius: 10,
          borderWidth: 2,
          borderColor: color.toLowerCase() === String(value).toLowerCase() ? "#ffffff" : "#00000000",
          center: true,
          onClick: () => onPick(color),
        },
        Box({ width: 14, height: 14, radius: 7, background: color }),
      ),
    ),
  );

/** 12 点 LED 亮度条：点第 i 个点 → 亮度 i×2/11（0–2）。 */
const Brightness = ({ value, onPick }) =>
  Row(
    { tw: "gap-[5px] items-center" },
    Array.from({ length: 12 }, (_, i) => {
      const v = (i * 2) / 11;
      const lit = value > 0 && v <= value + 1e-6;
      return Box({ width: 9, height: 9, radius: 5, background: lit ? "#ffffff" : "#ffffff33", onClick: () => onPick(v) });
    }),
  );

/** LED 键分段（TokenBar 的 LEDChoice）。 */
/** LED 键分段。label 只能是字模支持的大写英文，中文说明放在左侧 Label。 */
const Choice = ({ options, value, onPick }) =>
  Row(
    { tw: "gap-[6px] items-center" },
    options.map((o) =>
      Key({ text: o.label, color: o.value === value ? "#ffb31a" : "#ffffff", on: o.value === value, onClick: () => onPick(o.value) }),
    ),
  );

const Field = (label, ...children) =>
  Row({ tw: "items-center justify-between gap-[12px] min-w-0", fillWidth: true }, Label(label), ...children);

const SectionTitle = (text) =>
  Row({ tw: "items-center gap-[8px] pt-[4px]", fillWidth: true }, Led({ text, dot: 1.5, color: "#ffffffb3" }), Hairline());

// ---------- 各页 ----------

const generalPage = (language) => {
  const { look } = getState();
  return Column(
    { tw: "gap-[10px]", fillWidth: true },
    SectionTitle("colors"),
    Field(t("look.claude", language), Swatches({ value: look.colors.claude, onPick: (c) => setLookColor("claude", c) })),
    Field(t("look.codex", language), Swatches({ value: look.colors.codex, onPick: (c) => setLookColor("codex", c) })),
    Field(t("look.text", language), Swatches({ value: look.colors.text, onPick: (c) => setLookColor("text", c) })),
    Field(t("look.timer", language), Swatches({ value: look.colors.timer, onPick: (c) => setLookColor("timer", c) })),
    SectionTitle("display"),
    Field(
      t("look.dots", language),
      Choice({
        options: [
          { value: true, label: "ROUND" },
          { value: false, label: "SQUARE" },
        ],
        value: look.round,
        onPick: (v) => setLook({ round: v }),
      }),
    ),
    Field(t("look.brightness", language), Brightness({ value: look.glow, onPick: (v) => setLook({ glow: v }) })),
    Field(t("look.levelColors", language), Switch({ on: look.levelColors, onClick: () => setLook({ levelColors: !look.levelColors }) })),
    Field(
      t("look.warnRed", language),
      Switch({ on: look.warnRed, accent: "#ff383d", disabled: look.levelColors, onClick: () => setLook({ warnRed: !look.warnRed }) }),
    ),
    Field(
      t("look.tray", language),
      Choice({
        options: [
          { value: "bar", label: "BARS" },
          { value: "ring", label: "RING" },
          { value: "both", label: "BOTH" },
        ],
        value: look.tray,
        onPick: (v) => setLook({ tray: v }),
      }),
    ),
    Field(
      t("look.language", language),
      Choice({
        options: [
          { value: "auto", label: "AUTO" },
          { value: "en", label: "EN" },
          { value: "zh", label: "ZH" },
        ],
        value: look.lang,
        onPick: (v) => setLook({ lang: v }),
      }),
    ),
    Row({ tw: "justify-end pt-[4px]" }, Key({ text: "RESET", onClick: resetLook, key: "key-reset-look" })),
  );
};

const sourceRow = (provider, language, now) => {
  const tone = { ok: "#38ff6b", missing: "#ffffff66", error: "#ff383d", loading: "#ffb31a" }[provider.status] ?? "#ffffff66";
  const detail = provider.balance
    ? provider.balance.text
    : provider.windows
        .slice(0, 2)
        .map((w) => `${w.label} ${percentText(usedNow(w, now))} · ${timeLeft(w, now, false)}`)
        .join("   ");
  return Column(
    { tw: "gap-[3px] py-[6px]", fillWidth: true },
    Row(
      { tw: "items-center gap-[8px]", fillWidth: true },
      Box({ width: 8, height: 8, radius: 4, background: tone, shrink: 0 }),
      Text({ text: provider.name, fontSize: 13, fontWeight: 600, tw: "text-white" }),
      provider.plan ? Text({ text: provider.plan, fontSize: 11, tw: "text-[#ffffff80]" }) : null,
      Spacer({ grow: 1 }),
      provider.url
        ? h("Button", { tw: "rounded-full px-[8px] py-[2px] bg-[#ffffff14]", onClick: () => openURL(provider.url) }, Text({ text: t("source.open", language), fontSize: 10, fontWeight: 600, tw: "text-[#ffffffcc]" }))
        : null,
    ),
    detail ? Text({ text: detail, fontSize: 11, tw: "text-[#ffffffb3] font-mono" }) : null,
    provider.error
      ? Text({ text: provider.error, fontSize: 11, tw: "text-[#ff8a8a]", wrap: true })
      : provider.hint && provider.status !== "ok"
        ? Text({ text: provider.hint, fontSize: 11, tw: "text-[#ffffff80]", wrap: true })
        : null,
  );
};

const relayRow = (relay, language, onEdit) =>
  Row(
    { tw: "items-center gap-[8px] py-[6px]", fillWidth: true },
    Box({ width: 8, height: 8, radius: 4, background: "#ffffff66", shrink: 0 }),
    Column(
      { tw: "gap-[2px] min-w-0", grow: 1 },
      Text({ text: relayDisplayName(relay), fontSize: 13, fontWeight: 600, tw: "text-white", singleLine: true }),
      Text({ text: `${RELAY_META[relay.type].label} · ${relay.baseUrl}${relay.path}`, fontSize: 11, tw: "text-[#ffffff80] truncate" }),
    ),
    h("Button", { tw: "rounded-full px-[8px] py-[2px] bg-[#ffffff14]", onClick: () => onEdit(relay) }, Text({ text: t("relay.edit", language), fontSize: 10, fontWeight: 600, tw: "text-[#ffffffcc]" })),
  );

const relayForm = (language) => {
  const { relayDraft: draft, relayMessage } = getState();
  const update = (patch) => {
    getState().relayDraft = { ...getState().relayDraft, ...patch };
    invalidate();
  };
  const isEditing = Boolean(draft.id);
  const isNewApi = draft.type === "newapi";
  const input = (key, extra = {}) =>
    h("TextInput", {
      key: `relay-${key}`,
      value: draft[key] ?? "",
      tw: "text-[13px]",
      onChange: (value) => update({ [key]: value }),
      ...extra,
    });

  return Column(
    { tw: "gap-[10px]", fillWidth: true },
    SectionTitle(isEditing ? "edit relay" : "add relay"),
    Field(
      t("relay.type", language),
      h("Segmented", {
        key: "relay-type",
        items: RELAY_TYPES.map((type) => ({ label: RELAY_META[type].label, value: type })),
        value: draft.type,
        onChange: (value) => RELAY_TYPES.includes(value) && update({ type: value }),
      }),
    ),
    Column({ tw: "gap-[4px]", fillWidth: true }, Label(t("relay.url", language)), input("baseUrl", { placeholder: t("relay.urlPlaceholder", language) })),
    Column({ tw: "gap-[4px]", fillWidth: true }, Label(t("relay.key", language)), input("token", { placeholder: t("relay.keyPlaceholder", language), password: true })),
    isNewApi
      ? Column({ tw: "gap-[4px]", fillWidth: true }, Label(t("relay.userId", language)), input("userId", { placeholder: t("relay.userIdPlaceholder", language) }))
      : null,
    Column({ tw: "gap-[4px]", fillWidth: true }, Label(t("relay.name", language)), input("name", { placeholder: t("relay.namePlaceholder", language) })),
    Column({ tw: "gap-[4px]", fillWidth: true }, Label(t("relay.path", language)), input("path", { placeholder: RELAY_META[draft.type].defaultPath })),
    relayMessage ? Text({ text: relayMessage, fontSize: 11, tw: "text-[#ff8a8a]", wrap: true }) : null,
    Row(
      { tw: "items-center gap-[8px] pt-[4px]", fillWidth: true },
      isEditing ? h("Button", { key: "relay-delete", onClick: () => void removeRelay(draft.id, language) }, Text({ text: t("relay.delete", language), fontSize: 12, textColor: "danger" })) : null,
      Spacer({ grow: 1 }),
      h("Button", { key: "relay-cancel", onClick: clearRelayDraft }, Text({ text: t("relay.cancel", language), fontSize: 12 })),
      h("PrimaryButton", { key: "relay-save", onClick: () => void saveRelay(draft, language) }, Text({ text: t("relay.save", language), fontSize: 12, fontWeight: 600 })),
    ),
  );
};

const sourcesPage = (language) => {
  const { relayDraft, providers } = getState();
  if (relayDraft) return relayForm(language);
  const now = Math.round(Date.now() / 1000);
  const relays = loadRelayConfigs();
  const builtins = BUILTIN_IDS.map((id) => providers.find((p) => p.id === id)).filter(Boolean);
  const hidden = hiddenIds();
  return Column(
    { tw: "gap-[2px]", fillWidth: true },
    SectionTitle("builtins"),
    builtins.map((p) => sourceRow(p, language, now)),
    // 隐藏的源在面板按键区是熄灭的；这里给一个显式入口把它们全部放出来
    hidden.length
      ? Row(
          { tw: "items-center justify-between pt-[4px]", fillWidth: true },
          Text({ text: t("sources.hidden", language, hidden.length), fontSize: 11, tw: "text-[#ffffff80]" }),
          Key({ text: "SHOW ALL", onClick: showAllSources, key: "key-show-all" }),
        )
      : null,
    SectionTitle("relays"),
    relays.length ? relays.map((relay) => relayRow(relay, language, startRelayDraft)) : Text({ text: t("relay.empty", language), fontSize: 12, tw: "text-[#ffffff80] py-[6px]" }),
    Row({ tw: "justify-end pt-[6px]" }, Key({ text: "ADD RELAY", onClick: () => startRelayDraft(null), key: "key-add-relay" })),
  );
};

const alertsPage = (language) => {
  const { look } = getState();
  const toggle = (key) => setLook({ alerts: { ...look.alerts, [key]: !look.alerts[key] } });
  return Column(
    { tw: "gap-[10px]", fillWidth: true },
    SectionTitle("notifications"),
    Field(t("alerts.t80", language), Switch({ on: look.alerts.t80, onClick: () => toggle("t80") })),
    Field(t("alerts.t95", language), Switch({ on: look.alerts.t95, accent: "#ff383d", onClick: () => toggle("t95") })),
    Field(t("alerts.reset", language), Switch({ on: look.alerts.reset, accent: "#33d9f2", onClick: () => toggle("reset") })),
    Text({ text: t("alerts.body80", language), fontSize: 11, tw: "text-[#ffffff80]" }),
  );
};

const aboutPage = (language) =>
  Column(
    { tw: "gap-[8px]", fillWidth: true },
    SectionTitle("token bar"),
    Row({ tw: "items-center gap-[8px]" }, Led({ text: "TOKENBAR", dot: 2, color: "#9e5cff" }), Text({ text: "0.1.0", fontSize: 12, tw: "text-[#ffffffb3] font-mono" })),
    Text({ text: t("about.design", language), fontSize: 11, tw: "text-[#ffffff80]", wrap: true }),
    Text({ text: t("about.data", language), fontSize: 11, tw: "text-[#ffffff80]", wrap: true }),
    Text({ text: "Apache-2.0", fontSize: 11, tw: "text-[#ffffff80]" }),
  );

// ---------- 中转站增删改 ----------

const saveRelay = async (draft, language) => {
  const parsed = normalizeRelayUrl(draft.baseUrl, draft.type);
  if (!parsed) return setRelayMessage(t("relay.needUrl", language));
  const tokens = readRelayTokens();
  const token = String(draft.token ?? "").trim() || (tokens[draft.id] ?? "");
  if (!token) return setRelayMessage(t("relay.needKey", language));

  // 动态网络授权必须在同步的用户激活里申请
  if (!STATIC_ORIGINS.has(parsed.origin)) {
    try {
      const granted = await requestNetwork(parsed.origin, parsed.isHttp);
      if (!granted) return setRelayMessage(t("relay.permissionDenied", language));
    } catch (error) {
      return setRelayMessage(`${t("relay.permission", language, parsed.origin)}：${error?.message ?? error}`);
    }
  }

  const relays = loadRelayConfigs();
  const id = draft.id ?? newRelayId();
  let name = String(draft.name ?? "").trim();
  if (!name) name = (await detectRelaySiteName(parsed.baseUrl, draft.type)) ?? "";
  const next = relays.filter((r) => r.id !== id);
  next.push({
    id,
    type: draft.type,
    name,
    baseUrl: parsed.baseUrl,
    path: normalizeRelayPath(draft.path ?? "", draft.type),
    userId: String(draft.userId ?? "").trim(),
  });
  saveRelayConfigs(next);
  try {
    await writeRelayTokens({ ...tokens, [id]: token });
  } catch (error) {
    return setRelayMessage(String(error?.message ?? error));
  }
  clearRelayDraft();
  await refresh();
};

const removeRelay = async (id, language) => {
  const relays = loadRelayConfigs();
  const target = relays.find((r) => r.id === id);
  const rest = relays.filter((r) => r.id !== id);
  saveRelayConfigs(rest);
  const tokens = readRelayTokens();
  delete tokens[id];
  try {
    await writeRelayTokens(tokens);
  } catch {
    // 密钥清理失败不阻塞删除配置
  }
  // 同一 origin 不再被任何中转站使用时回收授权
  if (target) {
    const parsed = normalizeRelayUrl(target.baseUrl, target.type);
    if (parsed && !STATIC_ORIGINS.has(parsed.origin) && !rest.some((r) => normalizeRelayUrl(r.baseUrl, r.type)?.origin === parsed.origin)) {
      await revokeNetwork(parsed.origin);
    }
  }
  clearRelayDraft();
  setRelayMessage(t("relay.deleted", language));
  await refresh();
};

// ---------- 组装 ----------

export const settingsPanel = () => {
  const language = lang();
  const { settingsTab } = getState();
  const page = {
    general: () => generalPage(language),
    sources: () => sourcesPage(language),
    alerts: () => alertsPage(language),
    about: () => aboutPage(language),
  }[settingsTab]?.() ?? generalPage(language);

  const frame = Box(
    {
      tw: "rounded-[22px]",
      fillWidth: true,
      // 机身完全不透明：顶部是黑 + 6% 白的高光，往下渐隐到纯黑。
      // （用半透明白会让宿主的 material 底色透出来，在 35% 处出现一条硬边）
      linearGradient: {
        angle: 180,
        stops: [
          { color: "#0f0f10", at: 0 },
          { color: "#000000", at: 0.35 },
          { color: "#000000", at: 1 },
        ],
      },
      borderLinearGradient: { from: "#ffffff33", to: "#ffffff0a", angle: 180 },
    },
    Column(
      { padding: BODY, gap: 10, fillWidth: true, minHeight: 0 },
      Row(
        { tw: "items-center gap-[8px]", fillWidth: true },
        Led({ text: "SETTINGS", dot: 2, color: "#ffffff" }),
        Spacer({ grow: 1 }),
        Key({ text: "BACK", onClick: () => setView("device"), key: "key-back" }),
      ),
      Row(
        { tw: "gap-[6px] items-center", fillWidth: true },
        TABS.map((tab) =>
          Key({
            text: tab.toUpperCase(),
            color: tab === settingsTab ? "#ffb31a" : "#ffffff",
            on: tab === settingsTab,
            onClick: () => setSettingsTab(tab),
            key: `key-tab-${tab}`,
          }),
        ),
      ),
      h("Scroll", { tw: "grow min-h-0 w-full" }, Box({ padding: 2, fillWidth: true }, page)),
    ),
  );

  return Column({ preferredWidth: PANEL_WIDTH, preferredHeight: 560, fillWidth: true }, Box({ padding: OUTER, fillWidth: true }, frame));
};

