// 数据层单测：窗口模型、中转站解析、告警状态机。node --test
import test from "node:test";
import assert from "node:assert/strict";

import { spanLabel, makeWindow, sortWindows, makeProvider, failedProvider, HOUR, DAY } from "../src/api/model.js";
import { parseWindowSpan, normalizeRelayUrl, normalizeRelayPath, formatAmount, parseSub2Api, parseNewApiBody, parseOpenRouter, parseGeneric, relayDisplayName } from "../src/api/relay/index.js";
import { runAlerts, clearAlertState } from "../src/alerts.js";

const NOW = 1_796_364_000;

test("spanLabel：整除才升级单位（与 TokenBar 的 label(minutes) 一致）", () => {
  assert.equal(spanLabel(5 * HOUR), "5H");
  assert.equal(spanLabel(7 * DAY), "7D");
  assert.equal(spanLabel(DAY), "1D");
  assert.equal(spanLabel(30 * DAY), "30D");
  // 不整除就保留原单位，不四舍五入、不产出「月」
  assert.equal(spanLabel(60 * DAY), "60D");
  assert.equal(spanLabel(100 * 60), "100M");
  assert.equal(spanLabel(36 * HOUR), "36H");
  assert.equal(spanLabel(31 * DAY), "31D");
  assert.equal(spanLabel(30 * 60), "30M");
  assert.equal(spanLabel(0), null);
  assert.equal(spanLabel(undefined), null);
});

test("makeWindow：无 span 时用 name，标签大写截断 8 字符", () => {
  assert.deepEqual(makeWindow({ id: "five_hour", usedPercent: 42, resetsAt: NOW, span: 5 * HOUR }), {
    id: "five_hour",
    label: "5H",
    usedPercent: 42,
    resetsAt: NOW,
    windowMinutes: 300,
  });
  const named = makeWindow({ id: "gemini-2.5-pro", usedPercent: 65, name: "2.5-pro" });
  assert.equal(named.label, "2.5-PRO");
  assert.equal(named.windowMinutes, null);
  assert.equal(named.resetsAt, null);
});

test("sortWindows：短窗在前，同长度保持数据源顺序", () => {
  const wins = [
    makeWindow({ id: "seven_day_opus", usedPercent: 55, span: 7 * DAY }),
    makeWindow({ id: "seven_day", usedPercent: 18, span: 7 * DAY }),
    makeWindow({ id: "five_hour", usedPercent: 42, span: 5 * HOUR }),
  ];
  assert.deepEqual(sortWindows(wins).map((w) => w.id), ["five_hour", "seven_day_opus", "seven_day"]);
});

test("failedProvider：凭据缺失归为 missing，其余为 error", () => {
  const missing = failedProvider({ id: "claude", kind: "builtin", name: "Claude" }, new Error("ENOENT: no such file"));
  assert.equal(missing.status, "missing");
  assert.equal(missing.windows.length, 0);
  const failed = failedProvider({ id: "claude", kind: "builtin", name: "Claude" }, new Error("HTTP 500"));
  assert.equal(failed.status, "error");
  assert.equal(failed.error, "HTTP 500");
});

test("makeProvider：余额型不产生窗口", () => {
  const p = makeProvider({ id: "relay:x", kind: "relay", name: "Relay", balance: { text: "$12.34" } });
  assert.equal(p.balance.text, "$12.34");
  assert.equal(p.windows.length, 0);
});

// ---------- 中转站 ----------

const relay = (type = "sub2api", extra = {}) => ({ id: "r1", type, name: "", baseUrl: "https://relay.example", path: "/v1/usage", userId: "", ...extra });

test("parseWindowSpan：daily / weekly / 5h / 30d", () => {
  assert.equal(parseWindowSpan("daily"), DAY);
  assert.equal(parseWindowSpan("weekly"), 7 * DAY);
  assert.equal(parseWindowSpan("5h"), 5 * HOUR);
  assert.equal(parseWindowSpan("30d"), 30 * DAY);
  assert.equal(parseWindowSpan("2w"), 14 * DAY);
  assert.equal(parseWindowSpan("90m"), 5400);
  assert.equal(parseWindowSpan("nope"), undefined);
});

test("normalizeRelayUrl：只留 origin + 路径，拒绝凭据与非 http", () => {
  assert.deepEqual(normalizeRelayUrl("https://relay.example/base/?x=1", "sub2api"), {
    baseUrl: "https://relay.example/base",
    origin: "https://relay.example",
    hostname: "relay.example",
    isHttp: false,
  });
  assert.equal(normalizeRelayUrl("http://relay.example", "generic").isHttp, true);
  assert.equal(normalizeRelayUrl("", "openrouter").baseUrl, "https://openrouter.ai");
  assert.equal(normalizeRelayUrl("https://user:pw@relay.example", "generic"), null);
  assert.equal(normalizeRelayUrl("ftp://relay.example", "generic"), null);
  assert.equal(normalizeRelayUrl("", "generic"), null);
});

test("normalizeRelayPath：空值回落到类型默认", () => {
  assert.equal(normalizeRelayPath("", "sub2api"), "/v1/usage");
  assert.equal(normalizeRelayPath("api/user/self", "newapi"), "/api/user/self");
  assert.equal(normalizeRelayPath("/custom", "generic"), "/custom");
});

test("formatAmount：$ 与单位字母", () => {
  assert.equal(formatAmount(12.345), "$12.35");
  assert.equal(formatAmount(12.345, "CNY"), "12.35 CNY");
  assert.equal(formatAmount(1, "USD"), "$1.00");
});

test("relayDisplayName：名称 > OpenRouter > 主机名", () => {
  assert.equal(relayDisplayName(relay("sub2api", { name: "My Relay" })), "My Relay");
  assert.equal(relayDisplayName(relay("openrouter")), "OpenRouter");
  assert.equal(relayDisplayName(relay("sub2api")), "relay.example");
});

test("parseSub2Api：订阅模式产出日 / 周 / 月窗口", () => {
  const p = parseSub2Api(relay(), {
    unit: "USD",
    planName: "Pro",
    subscription: {
      daily_usage_usd: 3,
      daily_limit_usd: 10,
      weekly_usage_usd: 20,
      weekly_limit_usd: 100,
      monthly_usage_usd: 30,
      monthly_limit_usd: 300,
      weekly_window_start: NOW,
    },
    remaining: 42.5,
  });
  assert.equal(p.windows.length, 3);
  assert.deepEqual(p.windows.map((w) => w.label), ["1D", "7D", "30D"]);
  assert.equal(p.windows[0].usedPercent, 30);
  assert.equal(p.windows[1].resetsAt, NOW + 7 * DAY);
  assert.equal(p.plan, "Pro");
  assert.equal(p.balance, null);
  assert.ok(p.extras.some((e) => e.id === "remaining" && e.value === "$42.50"));
});

test("parseSub2Api：钱包余额 → balance，无窗口", () => {
  const p = parseSub2Api(relay(), { unit: "USD", remaining: 12.34 });
  assert.equal(p.windows.length, 0);
  assert.equal(p.balance.text, "$12.34");
});

test("parseSub2Api：无限额度 → ∞", () => {
  const p = parseSub2Api(relay(), { unit: "USD", remaining: -1 });
  assert.equal(p.balance.text, "∞");
});

test("parseSub2Api：速率限制窗口", () => {
  const p = parseSub2Api(relay(), {
    unit: "USD",
    rate_limits: [{ window: "5h", limit: 10, used: 7, reset_at: NOW + 3600 }],
  });
  assert.equal(p.windows.length, 1);
  assert.equal(p.windows[0].label, "5H");
  assert.equal(p.windows[0].usedPercent, 70);
  assert.equal(p.windows[0].resetsAt, NOW + 3600);
});

test("parseSub2Api：Key 配额模式", () => {
  const p = parseSub2Api(relay(), { quota: { limit: 100, used: 25, remaining: 75, unit: "USD" } });
  assert.equal(p.windows.length, 1);
  assert.equal(p.windows[0].label, "QUOTA");
  assert.equal(p.windows[0].usedPercent, 25);
});

test("parseSub2Api：无效 Key 抛错", () => {
  assert.throws(() => parseSub2Api(relay(), { error: { message: "invalid key" } }), /invalid key/);
  assert.throws(() => parseSub2Api(relay(), { isValid: false }), /API key rejected/);
});

test("parseNewApiBody：/api/user/self 余额（内部配额单位 500000 = $1）", () => {
  const p = parseNewApiBody(relay("newapi"), { success: true, data: { quota: 5_000_000, used_quota: 1_000_000, group: "default" } });
  assert.equal(p.windows.length, 0);
  assert.equal(p.balance.text, "$10.00");
});

test("parseNewApiBody：/api/usage/token 配额", () => {
  const p = parseNewApiBody(relay("newapi"), {
    success: true,
    data: { object: "token_usage", total_granted: 5_000_000, total_used: 2_500_000, total_available: 2_500_000, name: "default" },
  });
  assert.equal(p.windows.length, 1);
  assert.equal(p.windows[0].usedPercent, 50);
  assert.equal(p.windows[0].label, "DEFAULT");
});

test("parseNewApiBody：订阅形状 + 已用金额", () => {
  const p = parseNewApiBody(relay("newapi"), { hard_limit_usd: 100 }, 73);
  assert.equal(p.windows.length, 1);
  assert.equal(p.windows[0].usedPercent, 73);
  assert.equal(p.windows[0].label, "SUBSCRIP");
});

test("parseNewApiBody：账户被禁用", () => {
  assert.throws(() => parseNewApiBody(relay("newapi"), { success: true, data: { quota: 1, status: 2 } }), /disabled/);
});

test("parseOpenRouter：/api/v1/key 周期额度", () => {
  const p = parseOpenRouter(relay("openrouter"), {
    data: { limit: 100, limit_remaining: 25, usage: 75, limit_reset: "daily", is_free_tier: false },
  });
  assert.equal(p.windows.length, 1);
  assert.equal(p.windows[0].label, "1D");
  assert.equal(p.windows[0].usedPercent, 75);
});

test("parseOpenRouter：/api/v1/credits 形状", () => {
  const p = parseOpenRouter(relay("openrouter"), { data: { total_credits: 50, total_usage: 20 } });
  assert.equal(p.windows[0].usedPercent, 40);
  assert.equal(p.windows[0].label, "CREDITS");
});

test("parseOpenRouter：无 limit 时用 credits 兜底", () => {
  const p = parseOpenRouter(relay("openrouter"), { data: { usage: 10 } }, { data: { total_credits: 100, total_usage: 30 } });
  assert.equal(p.windows.length, 1);
  assert.equal(p.windows[0].usedPercent, 30);
});

test("parseGeneric：remaining / quota / balance", () => {
  const withQuota = parseGeneric(relay("generic"), { quota: { limit: 10, used: 4 }, remaining: 6, unit: "USD" });
  assert.equal(withQuota.windows[0].usedPercent, 40);
  const wallet = parseGeneric(relay("generic"), { balance: 8.5 });
  assert.equal(wallet.windows.length, 0);
  assert.equal(wallet.balance.text, "$8.50");
  assert.throws(() => parseGeneric(relay("generic"), {}), /No balance or quota/);
});

// ---------- 告警 ----------

const provider = (windows) => ({ id: "claude", name: "Claude", status: "ok", windows });
const sent = [];

/** 每个用例开头先清空告警记录，避免跨用例污染；用例内部的多次 run() 要保留状态。 */
const run = (providers, settings, now = NOW) => {
  sent.length = 0;
  runAlerts(providers, settings, now, (title, body, tag) => sent.push({ title, body, tag }));
  return sent;
};

test("告警：80% / 95% 每个周期只发一次", () => {
  clearAlertState();
  const wins = [{ id: "five_hour", label: "5H", usedPercent: 82, resetsAt: NOW + 3600 }];
  const first = run([provider(wins)], { t80: true, t95: true, reset: true });
  assert.equal(first.length, 1);
  assert.match(first[0].title, /Claude 5H: 82%/);
  // 同一周期再跑一次不重复
  assert.equal(run([provider(wins)], { t80: true, t95: true, reset: true }).length, 0);
  // 跨过 95% 发第二条
  const hot = [{ id: "five_hour", label: "5H", usedPercent: 96, resetsAt: NOW + 3600 }];
  assert.equal(run([provider(hot)], { t80: true, t95: true, reset: true }).length, 1);
  // 新周期（resetsAt 变了）重新武装
  const next = [{ id: "five_hour", label: "5H", usedPercent: 82, resetsAt: NOW + 7200 }];
  assert.equal(run([provider(next)], { t80: true, t95: true, reset: true }).length, 1);
});

test("告警：开关关闭时不发", () => {
  clearAlertState();
  const wins = [{ id: "five_hour", label: "5H", usedPercent: 96, resetsAt: NOW + 3600 }];
  assert.equal(run([provider(wins)], { t80: false, t95: false, reset: false }).length, 0);
});

test("告警：重置时通知（上一轮 ≥50% 且窗口已过期）", () => {
  clearAlertState();
  const before = [{ id: "five_hour", label: "5H", usedPercent: 70, resetsAt: NOW + 60 }];
  run([provider(before)], { t80: false, t95: false, reset: true });
  const after = [{ id: "five_hour", label: "5H", usedPercent: 70, resetsAt: NOW + 60 }];
  const out = run([provider(after)], { t80: false, t95: false, reset: true }, NOW + 120);
  assert.equal(out.length, 1);
  assert.match(out[0].title, /Claude 5H freed/);
  // 之后不再重复
  assert.equal(run([provider(after)], { t80: false, t95: false, reset: true }, NOW + 180).length, 0);
});

test("告警：用量 <50% 时重置不通知", () => {
  clearAlertState();
  const before = [{ id: "five_hour", label: "5H", usedPercent: 30, resetsAt: NOW + 60 }];
  run([provider(before)], { t80: false, t95: false, reset: true });
  const out = run([provider(before)], { t80: false, t95: false, reset: true }, NOW + 120);
  assert.equal(out.length, 0);
});

test("告警：非 ok 状态的源跳过", () => {
  clearAlertState();
  const p = { id: "claude", name: "Claude", status: "error", windows: [{ id: "five_hour", label: "5H", usedPercent: 99, resetsAt: NOW + 60 }] };
  assert.equal(run([p], { t80: true, t95: true, reset: true }).length, 0);
});

test("告警：源短暂失败后恢复不重复通知（记录只增不删）", () => {
  clearAlertState();
  const wins = [{ id: "five_hour", label: "5H", usedPercent: 82, resetsAt: NOW + 3600 }];
  assert.equal(run([provider(wins)], { t80: true, t95: true, reset: true }).length, 1);
  // 限流 / 网络抖动：这一轮源不是 ok
  const failing = { id: "claude", name: "Claude", status: "error", windows: wins };
  assert.equal(run([failing], { t80: true, t95: true, reset: true }).length, 0);
  // 恢复后同一周期不该再发（上游 alertsSent 从不清理）
  assert.equal(run([provider(wins)], { t80: true, t95: true, reset: true }).length, 0);
});

test("告警：resetsAt 抖动 300s 内视为同一周期", () => {
  clearAlertState();
  const base = [{ id: "five_hour", label: "5H", usedPercent: 82, resetsAt: NOW + 3600 }];
  assert.equal(run([provider(base)], { t80: true, t95: true, reset: true }).length, 1);
  // 接口只给 reset_after_seconds 时每轮 resetsAt 都不同；上游 desktop 用 SAME_CYCLE = 300 兜住
  const jitter = [{ id: "five_hour", label: "5H", usedPercent: 82, resetsAt: NOW + 3600 + 120 }];
  assert.equal(run([provider(jitter)], { t80: true, t95: true, reset: true }).length, 0);
  // 超过容差才算新周期
  const next = [{ id: "five_hour", label: "5H", usedPercent: 82, resetsAt: NOW + 3600 + 600 }];
  assert.equal(run([provider(next)], { t80: true, t95: true, reset: true }).length, 1);
});

test("告警：检查全部窗口（不止前 2 个）", () => {
  clearAlertState();
  const wins = [
    { id: "five_hour", label: "5H", usedPercent: 10, resetsAt: NOW + 3600 },
    { id: "seven_day", label: "7D", usedPercent: 20, resetsAt: NOW + 7200 },
    { id: "seven_day_opus", label: "OPUS", usedPercent: 96, resetsAt: NOW + 7200 },
  ];
  const out = run([provider(wins)], { t80: true, t95: true, reset: true });
  assert.equal(out.length, 2); // opus 的 80 与 95（上游同时发两条）
  assert.ok(out.some((n) => n.title.includes("OPUS")));
});

test("告警：关掉开关也记账，重新打开不补发", () => {
  clearAlertState();
  const wins = [{ id: "five_hour", label: "5H", usedPercent: 96, resetsAt: NOW + 3600 }];
  assert.equal(run([provider(wins)], { t80: false, t95: false, reset: false }).length, 0);
  // 上游 webhook 变体：无论开关都标记已发，所以重新打开不会补发一条
  assert.equal(run([provider(wins)], { t80: true, t95: true, reset: true }).length, 0);
});

test("告警：源先翻到新周期，重置通知仍然发出（armed 记录）", () => {
  clearAlertState();
  const old = [{ id: "five_hour", label: "5H", usedPercent: 70, resetsAt: NOW + 60 }];
  run([provider(old)], { t80: false, t95: false, reset: true });
  // 源已经翻到新周期：resetsAt 变了，旧实现要求「本轮仍是旧周期」就永远漏报
  const fresh = [{ id: "five_hour", label: "5H", usedPercent: 3, resetsAt: NOW + 60 + 5 * 3600 }];
  const out = run([provider(fresh)], { t80: false, t95: false, reset: true }, NOW + 120);
  assert.equal(out.length, 1);
  assert.match(out[0].title, /freed/);
  // 不重复
  assert.equal(run([provider(fresh)], { t80: false, t95: false, reset: true }, NOW + 180).length, 0);
});

test("告警：armed 超过 6 小时视为陈旧，不再通知", () => {
  clearAlertState();
  const old = [{ id: "five_hour", label: "5H", usedPercent: 70, resetsAt: NOW + 60 }];
  run([provider(old)], { t80: false, t95: false, reset: true });
  const fresh = [{ id: "five_hour", label: "5H", usedPercent: 3, resetsAt: NOW + 86400 }];
  const out = run([provider(fresh)], { t80: false, t95: false, reset: true }, NOW + 60 + 7 * 3600);
  assert.equal(out.length, 0);
});
