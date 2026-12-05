// 设置视图：外观（全订阅自定义配色）、数据源（内置 + 统一 LED 风格中转站表单）、提醒、关于。
import { h, Box, Row, Column, Text, Key, Led, Spacer } from "./kit.js";
import { Label, Switch, Swatches, Brightness, Choice, Field, SectionTitle } from "./controls.js";
import { usedNow, timeLeft, percentText } from "../led/time.js";
import { t } from "../i18n.js";
import { RELAY_META, RELAY_TYPES, loadRelayConfigs, relayDisplayName } from "../api/relay/index.js";
import { saveRelay, removeRelay } from "../relay-actions.js";
import { BUILTIN_IDS } from "../api/builtin/index.js";
import { openURL, invalidate } from "../host.js";
import { clearRelayDraft, getState, hiddenIds, nowSeconds, ordered, providerColor, refresh, resetLook, setLook, setLookColor, setRelayMessage, setSettingsTab, setView, showAllSources, startRelayDraft } from "../store.js";
import { PANEL_WIDTH } from "./device.js";
import { UI } from "../led/theme.js";
import { OUTER, BODY, frame } from "./chrome.js";

const TABS = ["general", "sources", "alerts", "about"];
const SETTINGS_HEIGHT = 550;
const RELAY_LED_LABELS = {
  sub2api: "SUB2API",
  newapi: "NEW-API",
  openrouter: "OPENROUTER",
  generic: "GENERIC",
};

// ---------- 各页 ----------

const colorProviders = () => {
  const list = ordered();
  if (list.length) return list;
  return BUILTIN_IDS.map((id) => ({ id, name: id.toUpperCase() }));
};

const generalPage = () => {
  const { look } = getState();
  const sources = colorProviders();
  return Column(
    { tw: "gap-[6px]", fillWidth: true },
    SectionTitle("colors"),
    ...sources.map((p) =>
      Field(p.name.slice(0, 14), Swatches({ value: providerColor(p), onPick: (c) => setLookColor(p.id, c) })),
    ),
    Field(t("look.text"), Swatches({ value: look.colors.text, onPick: (c) => setLookColor("text", c) })),
    Field(t("look.timer"), Swatches({ value: look.colors.timer, onPick: (c) => setLookColor("timer", c) })),
    SectionTitle("display"),
    Field(
      t("look.dots"),
      Choice({
        options: [
          { value: true, label: "ROUND" },
          { value: false, label: "SQUARE" },
        ],
        value: look.round,
        onPick: (v) => setLook({ round: v }),
      }),
    ),
    Field(t("look.brightness"), Brightness({ value: look.glow, onPick: (v) => setLook({ glow: v }) })),
    Field(t("look.levelColors"), Switch({ on: look.levelColors, onClick: () => setLook({ levelColors: !look.levelColors }) })),
    Field(
      t("look.warnRed"),
      Switch({ on: look.warnRed, accent: UI.error, disabled: look.levelColors, onClick: () => setLook({ warnRed: !look.warnRed }) }),
    ),
    Field(
      t("look.tray"),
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
    Row({ tw: "justify-end pt-[4px]", fillWidth: true }, Key({ text: "RESET", onClick: resetLook, key: "key-reset-look" })),
  );
};

const sourceRow = (provider, now) => {
  const tone = { ok: UI.ok, missing: UI.muted, error: UI.error, loading: UI.accent }[provider.status] ?? UI.muted;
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
      Text({ text: provider.name, fontSize: 13, fontWeight: 600, tw: "text-white", singleLine: true }),
      provider.plan ? Text({ text: provider.plan, fontSize: 11, tw: "text-[#ffffff80]", singleLine: true }) : null,
      Spacer({ grow: 1 }),
      provider.url
        ? Key({ text: "OPEN", dot: 1.15, compact: true, onClick: () => openURL(provider.url) })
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

const relayRow = (relay, provider, now, onEdit) => {
  const tone = { ok: UI.ok, missing: UI.muted, error: UI.error, loading: UI.accent }[provider?.status] ?? UI.muted;
  const detail = provider?.balance
    ? provider.balance.text
    : (provider?.windows ?? [])
        .slice(0, 2)
        .map((w) => `${w.label} ${percentText(usedNow(w, now))} · ${timeLeft(w, now, false)}`)
        .join("   ");
  return Column(
    { tw: "gap-[3px] py-[6px]", fillWidth: true },
    Row(
      { tw: "items-center gap-[8px]", fillWidth: true },
      Box({ width: 8, height: 8, radius: 4, background: tone, shrink: 0 }),
      Column(
        { tw: "gap-[2px] min-w-0", grow: 1 },
        Text({ text: relayDisplayName(relay), fontSize: 13, fontWeight: 600, tw: "text-white", singleLine: true }),
        Text({ text: `${RELAY_META[relay.type].label} · ${relay.baseUrl}${relay.path}`, fontSize: 11, tw: "text-[#ffffff80] truncate" }),
      ),
      Key({ text: "EDIT", dot: 1.15, compact: true, onClick: () => onEdit(relay) }),
    ),
    detail ? Text({ text: detail, fontSize: 11, tw: "text-[#ffffffb3] font-mono" }) : null,
    provider?.error ? Text({ text: provider.error, fontSize: 11, tw: "text-[#ff8a8a]", wrap: true }) : null,
  );
};

const relayForm = () => {
  const { relayDraft: draft, relayMessage } = getState();
  const update = (patch) => {
    getState().relayDraft = { ...getState().relayDraft, ...patch };
    invalidate();
  };
  const isEditing = Boolean(draft.id);
  const isNewApi = draft.type === "newapi";
  const input = (key, extra = {}) =>
    h("TextInputBase", {
      key: `relay-${key}`,
      value: draft[key] ?? "",
      height: 32,
      radius: 8,
      background: "#0b0b0e",
      borderWidth: 1,
      borderColor: "#ffffff29",
      textColor: "#ffffff",
      focused: { borderColor: UI.accent, background: "#111116" },
      tw: "text-[12px] font-mono px-[10px]",
      fillWidth: true,
      onChange: (value) => update({ [key]: value }),
      ...extra,
    });

  return Column(
    { tw: "gap-[10px]", fillWidth: true },
    SectionTitle(isEditing ? "edit relay" : "add relay"),
    Column(
      { tw: "gap-[6px]", fillWidth: true },
      Label(t("relay.type")),
      Choice({
        options: RELAY_TYPES.map((type) => ({
          value: type,
          label: RELAY_LED_LABELS[type] ?? type.toUpperCase(),
          key: `relay-type-${type}`,
        })),
        value: draft.type,
        dot: 1.35,
        compact: true,
        gap: 6,
        onPick: (value) => RELAY_TYPES.includes(value) && update({ type: value }),
      }),
    ),
    Column({ tw: "gap-[4px]", fillWidth: true }, Label(t("relay.url")), input("baseUrl", { placeholder: t("relay.urlPlaceholder") })),
    Column({ tw: "gap-[4px]", fillWidth: true }, Label(t("relay.key")), input("token", { placeholder: t("relay.keyPlaceholder"), password: true })),
    isNewApi
      ? Column({ tw: "gap-[4px]", fillWidth: true }, Label(t("relay.userId")), input("userId", { placeholder: t("relay.userIdPlaceholder") }))
      : null,
    Column({ tw: "gap-[4px]", fillWidth: true }, Label(t("relay.name")), input("name", { placeholder: t("relay.namePlaceholder") })),
    Column({ tw: "gap-[4px]", fillWidth: true }, Label(t("relay.path")), input("path", { placeholder: RELAY_META[draft.type].defaultPath })),
    relayMessage
      ? Text({
          text: relayMessage.text,
          fontSize: 11,
          tw: relayMessage.kind === "error" ? "text-[#ff8a8a]" : "text-[#59d973]",
          wrap: true,
        })
      : null,
    Row(
      { tw: "items-center gap-[8px] pt-[6px]", fillWidth: true },
      isEditing ? Key({ text: "DELETE", color: UI.error, on: true, onClick: () => void deleteRelay(draft.id), key: "relay-delete" }) : null,
      Spacer({ grow: 1 }),
      Key({ text: "CANCEL", on: false, onClick: clearRelayDraft, key: "relay-cancel" }),
      Key({ text: "SAVE", color: UI.ok, on: true, onClick: () => void submitRelay(draft), key: "relay-save" }),
    ),
  );
};

const sourcesPage = () => {
  const { relayDraft, providers } = getState();
  if (relayDraft) return relayForm();
  const now = nowSeconds();
  const relays = loadRelayConfigs();
  const builtins = BUILTIN_IDS.map((id) => providers.find((p) => p.id === id)).filter(Boolean);
  const hidden = hiddenIds();
  return Column(
    { tw: "gap-[2px]", fillWidth: true },
    SectionTitle("builtins"),
    builtins.map((p) => sourceRow(p, now)),
    // 隐藏的源在面板按键区是熄灭的；这里给一个显式入口把它们全部放出来
    hidden.length
      ? Row(
          { tw: "items-center justify-between pt-[4px]", fillWidth: true },
          Text({ text: t("sources.hidden", hidden.length), fontSize: 11, tw: "text-[#ffffff80]" }),
          Key({ text: "SHOW ALL", onClick: showAllSources, key: "key-show-all" }),
        )
      : null,
    SectionTitle("relays"),
    relays.length
      ? relays.map((relay) => relayRow(relay, providers.find((p) => p.id === `relay:${relay.id}`), now, startRelayDraft))
      : Text({ text: t("relay.empty"), fontSize: 12, tw: "text-[#ffffff80] py-[6px]" }),
    Row({ tw: "justify-end pt-[6px]", fillWidth: true }, Key({ text: "ADD RELAY", onClick: () => startRelayDraft(null), key: "key-add-relay" })),
  );
};

const alertsPage = () => {
  const { look } = getState();
  const toggle = (key) => setLook({ alerts: { ...look.alerts, [key]: !look.alerts[key] } });
  return Column(
    { tw: "gap-[8px]", fillWidth: true },
    SectionTitle("notifications"),
    Field(t("alerts.t80"), Switch({ on: look.alerts.t80, onClick: () => toggle("t80") })),
    Field(t("alerts.t95"), Switch({ on: look.alerts.t95, accent: UI.error, onClick: () => toggle("t95") })),
    Field(t("alerts.reset"), Switch({ on: look.alerts.reset, accent: "#33d9f2", onClick: () => toggle("reset") })),
    Text({ text: t("alerts.body80"), fontSize: 11, tw: "text-[#ffffff80]" }),
  );
};

const aboutPage = () =>
  Column(
    { tw: "gap-[8px]", fillWidth: true },
    SectionTitle("token bar"),
    Row({ tw: "items-center gap-[8px]" }, Led({ text: "TOKENBAR", dot: 2, color: "#9e5cff" }), Text({ text: "0.1.0", fontSize: 12, tw: "text-[#ffffffb3] font-mono" })),
    Text({ text: t("about.design"), fontSize: 11, tw: "text-[#ffffff80]", wrap: true }),
    Text({ text: t("about.data"), fontSize: 11, tw: "text-[#ffffff80]", wrap: true }),
    Text({ text: "Apache-2.0", fontSize: 11, tw: "text-[#ffffff80]" }),
  );

// ---------- 中转站增删改 ----------

const runRelayAction = async (action, onDone) => {
  const result = await action();
  if (!result.ok) return setRelayMessage("error", result.error);
  onDone();
  await refresh();
};

const submitRelay = (draft) =>
  runRelayAction(() => saveRelay(draft), () => {
    clearRelayDraft();
    setRelayMessage(null, null);
  });

const deleteRelay = (id) =>
  runRelayAction(() => removeRelay(id), () => {
    clearRelayDraft();
    setRelayMessage("ok", t("relay.deleted"));
  });

// ---------- 组装 ----------

export const settingsPanel = () => {
  const { settingsTab } = getState();
  const page = {
    general: () => generalPage(),
    sources: () => sourcesPage(),
    alerts: () => alertsPage(),
    about: () => aboutPage(),
  }[settingsTab]?.() ?? generalPage();

  const body = Column(
    { padding: BODY, gap: 10, fillWidth: true, fillHeight: true, minHeight: 0 },
    Row(
      { tw: "items-center gap-[8px]", height: 28, fillWidth: true },
      Led({ text: "SETTINGS", dot: 2, color: "#ffffff" }),
      Spacer({ grow: 1 }),
      Key({ text: "BACK", onClick: () => setView("device"), key: "key-back" }),
    ),
    Row(
      { tw: "gap-[6px] items-center", height: 28, fillWidth: true },
      TABS.map((tab) =>
        Key({
          text: tab.toUpperCase(),
          color: tab === settingsTab ? UI.accent : "#ffffff",
          on: tab === settingsTab,
          onClick: () => setSettingsTab(tab),
          key: `key-tab-${tab}`,
        }),
      ),
    ),
    h("Scroll", { tw: "grow min-h-0 w-full" }, Box({ padding: 2, fillWidth: true }, page)),
  );

  const shell = frame({ fillHeight: true }, body);
  return Column(
    { preferredWidth: PANEL_WIDTH, preferredHeight: SETTINGS_HEIGHT, fillWidth: true, fillHeight: true },
    OUTER > 0 ? Box({ padding: OUTER, fillWidth: true, fillHeight: true }, shell) : shell,
  );
};
