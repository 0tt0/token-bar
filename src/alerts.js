// 阈值告警：80% / 95% / 重置。每个 (源, 窗口, 阈值) 在每个 reset 周期内只发一次。
// 记录在 localStorage：窗口状态键 = `<provider>|<window>`，阈值键 = `<provider>|<window>#<threshold>`，
// 阈值键的值是它所属的 reset 周期（resetsAt）。周期一变，旧记录自动失效。
import { readJSON, writeJSON } from "./persist.js";
import { notify } from "./host.js";
import { usedNow } from "./led/time.js";
import { t } from "./i18n.js";

const KEY = "token-bar:alerts:v1";

/** 清空告警记录（单测与「恢复默认」用）。 */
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
  const cycles = new Map();

  for (const p of providers) {
    if (p.status !== "ok") continue;
    for (const w of p.windows.slice(0, 2)) {
      const key = `${p.id}|${w.id}`;
      const cycle = w.resetsAt ?? 0;
      const pct = usedNow(w, now);
      const prev = store[key];
      cycles.set(key, cycle);

      for (const threshold of [80, 95]) {
        if (!settings[threshold === 80 ? "t80" : "t95"] || pct < threshold) continue;
        const alertKey = `${key}#${threshold}`;
        if (store[alertKey] === cycle) continue;
        next[alertKey] = cycle;
        notifyFn(
          `${p.name} ${w.label}: ${Math.round(pct)}%`,
          t(threshold === 80 ? "alerts.body80" : "alerts.body95", lang),
          `token-bar:${alertKey}`,
        );
      }

      // 重置：上一轮在同一周期里记过 ≥50%，而窗口现在已经过期
      if (
        settings.reset &&
        w.resetsAt != null &&
        w.resetsAt <= now &&
        prev &&
        prev.cycle === cycle &&
        prev.lastPct >= 50
      ) {
        notifyFn(t("alerts.resetTitle", lang, p.name, w.label), t("alerts.resetBody", lang), `token-bar:${key}:reset`);
      }

      next[key] = { cycle, lastPct: pct };
    }
  }

  // 保留仍然有效的阈值记录（周期没变的）；周期变了的随旧周期一起清掉
  for (const [key, value] of Object.entries(store)) {
    if (typeof value === "object") continue; // 窗口状态本轮已重写
    if (cycles.get(key.split("#")[0]) === value && !(key in next)) next[key] = value;
  }

  writeJSON(KEY, next);
};
