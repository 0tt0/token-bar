// 四个内置源的冒烟测试：用假宿主 + stub fetch 跑一遍真实的取数路径。
// 目的不是校验业务数值（那是 data.test.js 的事），而是抓住「重命名后遗留未定义标识符」
// 这类 esbuild 不报错、只在运行时才炸的问题（曾被 CLAUDE_PLANS / PATHS 坑过两次）。
import test from "node:test";
import assert from "node:assert/strict";

const NOW = 1_796_364_000;

/** 挂一个最小可用的假 $metrix：文件系统 + secret + 钥匙串。 */
const host = (files = {}, secrets = {}) => {
  globalThis.$metrix = {
    userName: "tester",
    readFile: async (path) => {
      if (path in files) return files[path];
      throw new Error(`ENOENT: ${path}`);
    },
    secret: (name) => secrets[name] ?? "",
    readCredential: async () => null,
  };
};

/** 挂 fetch：按 URL 子串匹配返回 JSON，未匹配一律 404。 */
const network = (routes) => {
  globalThis.fetch = async (url) => {
    const target = String(url);
    const hit = Object.entries(routes).find(([needle]) => target.includes(needle));
    if (!hit) return new Response("not found", { status: 404 });
    const body = typeof hit[1] === "function" ? hit[1]() : hit[1];
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
};

const credentials = {
  "~/.claude/.credentials.json": JSON.stringify({ claudeAiOauth: { accessToken: "tok", subscriptionType: "max" } }),
  "~/.codex/auth.json": JSON.stringify({ tokens: { access_token: "tok", account_id: "acc" } }),
  "~/.gemini/oauth_creds.json": JSON.stringify({ access_token: "tok", expiry_date: (NOW + 3600_000) }),
  "~/.grok/auth.json": JSON.stringify({ "https://accounts.x.ai/sign-in": { key: "tok" } }),
};

const routes = {
  "api.anthropic.com/api/oauth/usage": {
    five_hour: { utilization: 42, resets_at: NOW + 9600 },
    seven_day: { utilization: 18, resets_at: NOW + 500_000 },
  },
  "chatgpt.com/backend-api/wham/usage": {
    plan_type: "plus",
    rate_limit: {
      primary_window: { used_percent: 73, limit_window_seconds: 18000, reset_after_seconds: 10_800 },
      secondary_window: { used_percent: 91, limit_window_seconds: 604800, reset_at: NOW + 350_000 },
    },
  },
  "loadCodeAssist": { currentTier: { name: "Free" } },
  "retrieveUserQuota": {
    buckets: [
      { modelId: "gemini-2.5-pro", remainingFraction: 0.35, resetTime: new Date((NOW + 7200) * 1000).toISOString() },
      { modelId: "gemini-2.5-flash", remainingFraction: 0.8 },
    ],
  },
  "cli-chat-proxy.grok.com/v1/billing": {
    config: {
      creditUsagePercent: 64,
      subscriptionTier: "supergrok",
      currentPeriod: { start: NOW - 1000, end: NOW + 1_700_000 },
    },
  },
};

test("内置源冒烟：四个源都能真实取到窗口，且不是「标识符未定义」", async () => {
  host(credentials);
  network(routes);
  const { loadAllBuiltins } = await import("../src/api/builtin/index.js");
  const result = await loadAllBuiltins({});

  assert.deepEqual(result.map((p) => p.id), ["claude", "codex", "gemini", "grok"]);
  for (const provider of result) {
    assert.equal(provider.status, "ok", `${provider.id}: ${provider.error ?? ""}`);
    assert.ok(provider.windows.length > 0, `${provider.id} 没有窗口`);
    // 回归哨兵：任何 ReferenceError 都会出现在 error 里
    assert.doesNotMatch(provider.error ?? "", /is not defined|undefined is not/);
  }
});

test("内置源冒烟：窗口口径与标签", async () => {
  host(credentials);
  network(routes);
  const { loadAllBuiltins } = await import("../src/api/builtin/index.js");
  const byId = Object.fromEntries((await loadAllBuiltins({})).map((p) => [p.id, p]));

  assert.deepEqual(byId.claude.windows.map((w) => w.label), ["5H", "7D"]);
  assert.equal(byId.claude.plan, "Max");
  assert.deepEqual(byId.codex.windows.map((w) => w.label), ["5H", "7D"]);
  assert.equal(byId.codex.plan, "Plus");
  // Gemini 按 family 聚合，标签固定 PRO / FL
  assert.deepEqual(byId.gemini.windows.map((w) => w.label), ["PRO", "FL"]);
  assert.equal(byId.gemini.windows[0].usedPercent, 65);
  assert.equal(byId.grok.windows[0].usedPercent, 64);
});

test("内置源冒烟：凭据缺失落成 missing 而不是崩", async () => {
  host({});
  network({});
  const { loadAllBuiltins } = await import("../src/api/builtin/index.js");
  for (const provider of await loadAllBuiltins({})) {
    assert.ok(["missing", "error"].includes(provider.status), provider.id);
    assert.equal(provider.windows.length, 0);
    assert.doesNotMatch(provider.error ?? "", /is not defined/);
  }
});
