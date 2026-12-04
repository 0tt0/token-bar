// 各中转站响应 → 本仓窗口模型。字段口径取自 aiusage.bar（Apache-2.0）。
import { asNumber, asText, asSeconds, asPercent } from "../http.js";
import { makeProvider, makeWindow, DAY } from "../model.js";
import { formatAmount, parseWindowSpan, relayDisplayName, relayId } from "./config.js";

/** new-api / one-api 的内部配额单位：500,000 = $1。 */
const NEWAPI_QUOTA_PER_USD = 500_000;

const formatDateShort = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);

// ---------- 解析 ----------

const pctOf = (used, limit) => (limit === undefined || limit <= 0 ? undefined : asPercent(((used ?? 0) / limit) * 100));

const relayError = (json, fallback) => {
  const err = json.error;
  const message = (typeof err === "object" ? asText(err?.message) : asText(err)) ?? asText(json.message);
  return message || fallback;
};

/** 汇总：windows + extras → provider；只有余额时落到 balance。 */
const buildRelay = (relay, { plan, windows = [], extras = [] }) => {
  const summary = extras.find((e) => e.summary) ?? extras.find((e) => e.id === "remaining" || e.id === "balance");
  const balance = !windows.length && summary ? { text: summary.value } : null;
  return makeProvider({
    id: relayId(relay.id),
    kind: "relay",
    name: relayDisplayName(relay),
    plan,
    url: relay.baseUrl,
    windows,
    balance,
    extras: extras.filter((e) => e !== summary || !balance),
  });
};

export const parseSub2Api = (relay, json) => {
  if (json.error || json.isValid === false) throw new Error(relayError(json, "API key rejected or query failed"));
  const unit = asText(json.unit) ?? "USD";
  const windows = [];
  const extras = [];
  let plan = asText(json.planName);

  // 1. 订阅模式：日 / 周 / 月窗口
  if (json.subscription && typeof json.subscription === "object") {
    const sub = json.subscription;
    const weeklyStart = asSeconds(sub.weekly_window_start);
    const addSubWindow = (key, span, usedVal, limitVal, resetsAt) => {
      const limit = asNumber(limitVal);
      const used = asNumber(usedVal) ?? 0;
      const pct = pctOf(used, limit);
      if (pct === undefined) return;
      windows.push(makeWindow({ id: key, usedPercent: pct, resetsAt, span }));
      extras.push({ id: `${key}-detail`, label: key.replace(/^sub-/, ""), value: `${formatAmount(used, unit)} / ${formatAmount(limit, unit)}` });
    };
    addSubWindow("sub-daily", DAY, sub.daily_usage_usd, sub.daily_limit_usd);
    addSubWindow("sub-weekly", 7 * DAY, sub.weekly_usage_usd, sub.weekly_limit_usd, weeklyStart ? weeklyStart + 7 * DAY : undefined);
    addSubWindow("sub-monthly", 30 * DAY, sub.monthly_usage_usd, sub.monthly_limit_usd);

    const remaining = asNumber(json.remaining);
    if (remaining !== undefined && remaining < 0) extras.push({ id: "remaining", label: "Remaining", value: "∞", summary: true });
    else if (remaining !== undefined) extras.push({ id: "remaining", label: "Remaining", value: formatAmount(remaining, unit), summary: true });
    else if (!windows.length) extras.push({ id: "remaining", label: "Remaining", value: "∞", summary: true });

    const expiresAt = asSeconds(sub.expires_at);
    if (expiresAt) extras.push({ id: "expires", label: "Expires", value: formatDateShort(expiresAt) });
    return buildRelay(relay, { plan: plan ?? "Subscription", windows, extras });
  }

  // 2. Key 配额模式
  if (json.quota && typeof json.quota === "object") {
    const q = json.quota;
    const qUnit = asText(q.unit) ?? unit;
    const limit = asNumber(q.limit);
    const used = asNumber(q.used);
    const remaining = asNumber(q.remaining);
    const pct = pctOf(used, limit);
    if (pct !== undefined) {
      windows.push(makeWindow({ id: "quota", usedPercent: pct, name: "Quota" }));
      const rem = remaining !== undefined ? Math.max(0, remaining) : Math.max(0, limit - (used ?? 0));
      extras.push({ id: "quota-detail", label: "Quota", value: `${formatAmount(rem, qUnit)} / ${formatAmount(limit, qUnit)}` });
    }
    if (remaining !== undefined) extras.push({ id: "remaining", label: "Remaining", value: formatAmount(remaining, qUnit), summary: true });
    else if (!windows.length && used !== undefined) extras.push({ id: "used", label: "Used", value: formatAmount(used, qUnit), summary: true });
    return buildRelay(relay, { plan: plan ?? "Quota", windows, extras });
  }

  // 3. 速率限制窗口
  if (Array.isArray(json.rate_limits) && json.rate_limits.length > 0) {
    for (const item of json.rate_limits) {
      if (!item || typeof item !== "object") continue;
      const winName = asText(item.window) ?? "Limit";
      const span = parseWindowSpan(winName);
      const limit = asNumber(item.limit);
      const used = asNumber(item.used);
      const pct = pctOf(used, limit);
      if (pct !== undefined) {
        windows.push(makeWindow({ id: `rl-${winName}`, usedPercent: pct, resetsAt: asSeconds(item.reset_at), span, name: span ? undefined : winName }));
        extras.push({ id: `rl-${winName}-detail`, label: winName, value: `${formatAmount(used ?? 0, unit)} / ${formatAmount(limit, unit)}` });
      } else {
        extras.push({ id: `rl-${winName}`, label: winName, value: used !== undefined ? formatAmount(used, unit) : "∞", summary: !extras.length });
      }
    }
    return buildRelay(relay, { plan: plan ?? "Rate limit", windows, extras });
  }

  // 4. 钱包余额
  const remaining = asNumber(json.remaining ?? json.balance);
  if (remaining === undefined) throw new Error("sub2api returned no balance data");
  if (plan === "Wallet") plan = undefined;
  extras.push({ id: "balance", label: "Balance", value: remaining < 0 ? "∞" : formatAmount(remaining, unit), summary: true });
  return buildRelay(relay, { plan, windows, extras });
};

const isNewApiSubscriptionShape = (json) =>
  json.hard_limit_usd !== undefined || json.soft_limit_usd !== undefined || json.system_hard_limit_usd !== undefined;

/** new-api 的 /api/usage/token 返回内部配额单位（500,000 = $1）。 */
const scaleTokenUsageAmount = (value, useQuotaUnits) =>
  value === undefined ? undefined : useQuotaUnits ? value / NEWAPI_QUOTA_PER_USD : value;

const parseNewApiSubscription = (relay, json, usedUsd) => {
  const err = relayError(json, "");
  if (err) throw new Error(err);
  const total = asNumber(json.hard_limit_usd) ?? asNumber(json.soft_limit_usd) ?? asNumber(json.system_hard_limit_usd);
  if (total === undefined) throw new Error("No subscription quota returned");
  const windows = [];
  const extras = [];
  if (usedUsd !== undefined && total > 0) {
    const remaining = Math.max(0, total - usedUsd);
    windows.push(makeWindow({ id: "subscription", usedPercent: asPercent((usedUsd / total) * 100), name: "Subscription" }));
    extras.push({ id: "remaining", label: "Remaining", value: formatAmount(remaining, "USD"), summary: true });
  } else {
    extras.push({ id: "total", label: "Total", value: formatAmount(total, "USD"), summary: true });
  }
  const accessUntil = asSeconds(json.access_until);
  if (accessUntil) extras.push({ id: "expires", label: "Expires", value: formatDateShort(accessUntil) });
  return buildRelay(relay, { plan: "Subscription", windows, extras });
};

export const parseNewApiBody = (relay, json, subscriptionUsedUsd) => {
  if (isNewApiSubscriptionShape(json)) return parseNewApiSubscription(relay, json, subscriptionUsedUsd);
  const ok = json.success === true || json.code === true;
  if (!ok) throw new Error(asText(json.message) ?? "Query failed");
  const data = json.data ?? {};
  const windows = [];
  const extras = [];

  // /api/usage/token 形状
  if (data.total_available !== undefined || data.total_used !== undefined || data.unlimited_quota !== undefined) {
    const rawGranted = asNumber(data.total_granted);
    const rawUsed = asNumber(data.total_used);
    const rawAvailable = asNumber(data.total_available);
    const nums = [rawGranted, rawUsed, rawAvailable].filter((n) => n !== undefined && n > 0);
    const useQuotaUnits =
      data.object === "token_usage" || (nums.length > 0 && nums.every(Number.isInteger) && Math.max(...nums) >= 1000);
    const granted = scaleTokenUsageAmount(rawGranted, useQuotaUnits);
    const used = scaleTokenUsageAmount(rawUsed, useQuotaUnits);
    const available = scaleTokenUsageAmount(rawAvailable, useQuotaUnits);
    const unlimited = Boolean(data.unlimited_quota);
    const tokenName = asText(data.name);

    if (unlimited) {
      extras.push({ id: "remaining", label: "Remaining", value: "∞", summary: true });
      if (used !== undefined) extras.push({ id: "used", label: "Used", value: formatAmount(used, "USD") });
    } else {
      const total = granted ?? (available !== undefined && used !== undefined ? available + used : undefined);
      const pct = pctOf(used, total);
      if (pct !== undefined) {
        windows.push(makeWindow({ id: "token-quota", usedPercent: pct, name: tokenName ?? "Token" }));
        const rem = available !== undefined ? Math.max(0, available) : Math.max(0, total - (used ?? 0));
        extras.push({ id: "token-detail", label: tokenName ?? "Token", value: `${formatAmount(rem, "USD")} / ${formatAmount(total, "USD")}` });
      }
      if (available !== undefined) extras.push({ id: "remaining", label: "Remaining", value: formatAmount(available, "USD"), summary: true });
      else if (used !== undefined) extras.push({ id: "used", label: "Used", value: formatAmount(used, "USD"), summary: true });
    }
    const expiresAt = asSeconds(data.expires_at);
    if (expiresAt) extras.push({ id: "expires", label: "Expires", value: formatDateShort(expiresAt) });
    return buildRelay(relay, { plan: tokenName, windows, extras });
  }

  // /api/user/self 形状（账户余额）
  const quota = asNumber(data.quota);
  const usedQuota = asNumber(data.used_quota);
  if (quota === undefined && usedQuota === undefined) throw new Error("No account quota returned");
  if (!(data.status === undefined || data.status === null || data.status === 1)) throw new Error("Account is disabled");
  const group = asText(data.group);
  const plan = group && group.toLowerCase() !== "default" ? group : undefined;
  if (quota !== undefined) extras.push({ id: "balance", label: "Balance", value: formatAmount(quota / NEWAPI_QUOTA_PER_USD, "USD"), summary: true });
  if (usedQuota !== undefined) extras.push({ id: "used", label: "Used", value: formatAmount(usedQuota / NEWAPI_QUOTA_PER_USD, "USD"), summary: quota === undefined });
  return buildRelay(relay, { plan, windows, extras });
};

export const parseOpenRouter = (relay, json, creditsJson) => {
  if (json.error) throw new Error(relayError(json, "OpenRouter 查询失败"));
  const data = json.data;
  if (!data || typeof data !== "object") throw new Error("OpenRouter 未返回有效数据");
  const windows = [];
  const extras = [];

  // 直接是 /api/v1/credits 形状
  if (data.total_credits !== undefined || data.total_usage !== undefined) {
    const total = asNumber(data.total_credits);
    const used = asNumber(data.total_usage);
    const remaining = total !== undefined && used !== undefined ? Math.max(0, total - used) : total;
    const pct = pctOf(used, total);
    if (pct !== undefined) {
      windows.push(makeWindow({ id: "credits", usedPercent: pct, name: "Credits" }));
      extras.push({ id: "credits-detail", label: "Credits", value: `${formatAmount(used ?? 0, "USD")} / ${formatAmount(total, "USD")}` });
    }
    if (remaining !== undefined) extras.push({ id: "remaining", label: "Remaining", value: formatAmount(remaining, "USD"), summary: true });
    return buildRelay(relay, { plan: "Credits", windows, extras });
  }

  let limit = asNumber(data.limit);
  let remaining = asNumber(data.limit_remaining);
  let used = asNumber(data.usage);
  const creditsData = creditsJson?.data;
  if (limit === undefined && remaining === undefined && creditsData) {
    const totalCredits = asNumber(creditsData.total_credits);
    const totalUsage = asNumber(creditsData.total_usage);
    if (totalCredits !== undefined) {
      limit = totalCredits;
      if (totalUsage !== undefined) {
        used = totalUsage;
        remaining = Math.max(0, totalCredits - totalUsage);
      } else remaining = totalCredits;
    }
  }

  const resetSpan = parseWindowSpan(asText(data.limit_reset) ?? "");
  const isFree = Boolean(data.is_free_tier);
  // 周期重置的 key：limit - limit_remaining 更接近本期用量
  const windowUsed = limit !== undefined && remaining !== undefined ? Math.max(0, limit - remaining) : used;
  const pct = pctOf(windowUsed, limit);
  if (pct !== undefined) {
    windows.push(
      makeWindow({
        id: resetSpan ? `limit-${resetSpan}` : "limit",
        usedPercent: pct,
        span: resetSpan,
        name: resetSpan ? undefined : "Limit",
      }),
    );
    const rem = remaining !== undefined ? Math.max(0, remaining) : Math.max(0, limit - (windowUsed ?? 0));
    extras.push({ id: "limit-detail", label: "Limit", value: `${formatAmount(rem, "USD")} / ${formatAmount(limit, "USD")}` });
  }
  if (remaining !== undefined) extras.push({ id: "remaining", label: "Remaining", value: formatAmount(remaining, "USD"), summary: true });
  else extras.push({ id: "remaining", label: "Remaining", value: "∞", summary: true });
  if (used !== undefined && !windows.length) extras.push({ id: "used", label: "Used", value: formatAmount(used, "USD") });
  return buildRelay(relay, { plan: isFree ? "Free" : undefined, windows, extras });
};

export const parseGeneric = (relay, json) => {
  const isValid = json.is_active ?? json.isValid ?? true;
  if (isValid === false) throw new Error(asText(json.message) ?? "API Key 无效");
  const quota = json.quota && typeof json.quota === "object" ? json.quota : {};
  const unit = asText(json.unit) ?? asText(quota.unit) ?? "USD";
  const remaining = asNumber(json.remaining ?? quota.remaining ?? json.balance);
  const used = asNumber(quota.used ?? json.used);
  const limit = asNumber(quota.limit ?? json.limit);
  const windows = [];
  const extras = [];
  const pct = pctOf(used, limit);
  if (pct !== undefined) {
    windows.push(makeWindow({ id: "quota", usedPercent: pct, name: "Quota" }));
    const rem = remaining !== undefined ? Math.max(0, remaining) : Math.max(0, limit - (used ?? 0));
    extras.push({ id: "quota-detail", label: "Quota", value: `${formatAmount(rem, unit)} / ${formatAmount(limit, unit)}` });
  }
  if (remaining !== undefined) extras.push({ id: "remaining", label: "Remaining", value: formatAmount(remaining, unit), summary: true });
  else if (used !== undefined && !windows.length) extras.push({ id: "used", label: "Used", value: formatAmount(used, unit), summary: true });
  const note = asText(json.extra);
  if (note) extras.push({ id: "note", label: "Note", value: note });
  if (!windows.length && !extras.length) throw new Error("No balance or quota fields found");
  return buildRelay(relay, { plan: asText(json.planName), windows, extras });
};
