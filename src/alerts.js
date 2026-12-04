// 阈值告警：80% / 95% / 重置。每个 (源, 窗口, 阈值) 在每个 reset 周期内只发一次。
//
// 记录在 localStorage：
//   `<provider>|<window>`            → { cycle, lastPct }   上一轮看到的周期与用量
//   `<provider>|<window>#<threshold>` → cycle                该阈值已发过通知的周期
//   `<provider>|<window>#reset`       → cycle                重置通知已发过的周期
//
// 与 TokenBar 对齐的三个要点（详见 docs/bar-limits.md）：
// 1. **记录只增不删**（上游 `alertsSent` 从不清理）：源短暂失败 / 窗口暂时消失都不能丢记录，
//    否则恢复后会重复通知。只按 40 天淘汰（上游 desktop 的 KEEP）。
// 2. **周期容差 300s**（上游 desktop 的 SAME_CYCLE）：接口只给 `reset_after_seconds` 时
//    resetsAt 每轮都不同，不加容差会每次刷新都重发。
// 3. **重置通知用 armed 记录**（上游 Webhooks 的 `armed[key] = resetsAt`）：源一旦先翻到新周期
//    就再也等不到「已过期且仍返回旧 resetsAt」的那一轮，所以不要求本轮周期等于 armed。
import { readJSON, writeJSON } from "./persist.js";
import { notify } from "./host.js";
import { usedNow } from "./led/time.js";
import { t } from "./i18n.js";

const KEY = "token-bar:alerts:v1";
const SAME_CYCLE = 300; // 秒：resetsAt 读数抖动容差
const RESET_FRESH = 6 * 3600; // 秒：armed 超过 6h 视为陈旧（上游 Webhooks）
const KEEP = 40 * 86400; // 秒：阈值记录保留 40 天（上游 desktop）

/** 清空告警记录（设置页「恢复默认」与单测用）。 */
export const clearAlertState = () => writeJSON(KEY, {});

/**
 * @param {Array<object>} providers
 * @param {{t80: boolean, t95: boolean, reset: boolean}} settings
 * @param {string} lang
 * @param {number} now Unix 秒
 * @param {(title: string, body: string, tag: string) => unknown} [notifyFn] 默认走宿主通知
 */
export const runAlerts = (providers, settings, lang, now, notifyFn = notify) => {
  const store = readJSON(KEY, {});
  const next = {};
  const sameCycle = (a, b) => typeof a === "number" && Math.abs(a - b) <= SAME_CYCLE;

  for (const p of providers) {
    if (p.status !== "ok") continue;
    // 上游检查**全部**窗口（Claude 的 opus/sonnet、Gemini 第 3 个 family、Codex 的 review 额度都算）
    for (const w of p.windows) {
      const key = `${p.id}|${w.id}`;
      const cycle = w.resetsAt ?? 0;
      const pct = usedNow(w, now);
      const prev = store[key];

      for (const threshold of [80, 95]) {
        if (pct < threshold) continue;
        const alertKey = `${key}#${threshold}`;
        if (sameCycle(store[alertKey], cycle)) {
          next[alertKey] = store[alertKey]; // 同周期：保留原记录（周期值可能抖了几秒）
          continue;
        }
        // 无论开关是否打开都记账（上游 webhook 变体），避免关掉再打开时补发一条
        next[alertKey] = cycle;
        if (!settings[threshold === 80 ? "t80" : "t95"]) continue;
        notifyFn(
          `${p.name} ${w.label}: ${Math.round(pct)}%`,
          t(threshold === 80 ? "alerts.body80" : "alerts.body95", lang),
          `token-bar:${alertKey}`,
        );
      }

      // 重置：armed = 上一轮看到的 resetsAt。它已到期、且没发过、且不陈旧 → 发。
      // 门槛沿用上游 iOS 的 50%。
      const armed = prev?.cycle;
      if (armed && armed <= now && armed > now - RESET_FRESH && store[`${key}#reset`] !== armed) {
        next[`${key}#reset`] = armed;
        if (settings.reset && (prev?.lastPct ?? 0) >= 50) {
          notifyFn(t("alerts.resetTitle", lang, p.name, w.label), t("alerts.resetBody", lang), `token-bar:${key}:reset`);
        }
      }

      next[key] = { cycle, lastPct: pct };
    }
  }

  // 保留本轮没出现的记录（上游只增不删）
  for (const [key, value] of Object.entries(store)) if (!(key in next)) next[key] = value;
  // 淘汰 40 天前的阈值记录
  for (const [key, value] of Object.entries(next)) {
    if (typeof value === "number" && value > 0 && value < now - KEEP) delete next[key];
  }

  writeJSON(KEY, next);
};
