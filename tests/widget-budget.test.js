// 小组件 catalog 的字节预算守卫。
//
// 宿主对三档小组件合计有 512 KiB 的硬上限（`widget catalog exceeds %d bytes` /
// `widget usage exceeds size limit`，见 docs/bar-limits.md）。这个数字只在真实数据下
// 才看得出来，所以这里用「最坏情况」的 provider 集合把 widget() 真跑一遍，量出
// 序列化后的字节数——命令数与 path points 的预算由 led.test.js 管，这里只管字节。
import test from "node:test";
import assert from "node:assert/strict";

const CATALOG_LIMIT = 512 * 1024;
/** 留 10% 余量：宿主序列化、包装字段与未来新增的一两个读数都不在这份测算里。 */
const BUDGET = Math.floor(CATALOG_LIMIT * 0.9);

// store.js 在模块加载时就会读 localStorage，所以先把内存桩装上再动态 import。
const memory = new Map();
globalThis.localStorage = {
  getItem: (key) => (memory.has(key) ? memory.get(key) : null),
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: (key) => memory.delete(key),
  clear: () => memory.clear(),
};

const { getState, providerColor, setLookColor, resetLook } = await import("../src/store.js");
const { widget } = await import("../src/ui/widget.js");

const NOW = Math.round(Date.now() / 1000);

/** 最坏情况的窗口：100% 填充（每个点都点亮）+ 最长的倒计时节（6D8H）。 */
const worstWindow = (id, label) => ({
  id,
  label,
  usedPercent: 100,
  resetsAt: NOW + 6 * 86400 + 8 * 3600,
  windowMinutes: id === "five_hour" ? 300 : 10080,
});

const worstProvider = (id, name) => ({
  id,
  kind: "builtin",
  name,
  status: "ok",
  plan: name,
  url: null,
  windows: [worstWindow("five_hour", "5H"), worstWindow("seven_day", "7D")],
  balance: null,
  extras: [],
  error: null,
  hint: null,
  updatedAt: NOW,
});

const bytesOf = (tree) => Buffer.byteLength(JSON.stringify(tree), "utf8");

test("三档小组件合计在 512 KiB catalog 预算内（3 源 × 2 窗口 × 100%）", () => {
  const state = getState();
  state.hidden = new Set();
  state.windowMode = "both";
  state.providers = [
    worstProvider("claude", "Claude"),
    worstProvider("codex", "Codex"),
    worstProvider("gemini", "Gemini"),
  ];

  const out = widget(["small", "medium", "large"]);
  const total = bytesOf(out);
  const parts = ["small", "medium", "large"].map((key) => `${key} ${(bytesOf(out[key]) / 1024).toFixed(0)} KiB`);

  assert.ok(
    total <= BUDGET,
    `catalog ${(total / 1024).toFixed(1)} KiB 超过预算 ${(BUDGET / 1024).toFixed(1)} KiB（${parts.join(" / ")}）`,
  );

  // 三档都必须真的生成出来，别让「空树」把上面那条断言混过去
  for (const key of ["small", "medium", "large"]) {
    assert.equal(out[key]?.type, "Column", `${key} 应当是 Column 树`);
  }
});

test("单源单窗口时三档撑满全高且带深黑底座、不超预算", () => {
  const state = getState();
  state.hidden = new Set();
  state.windowMode = "short";
  state.providers = [worstProvider("claude", "Claude")];

  const out = widget(["small", "medium", "large"]);
  assert.ok(bytesOf(out) <= BUDGET, `单条 catalog ${(bytesOf(out) / 1024).toFixed(1)} KiB 超过预算`);
  for (const key of ["small", "medium", "large"]) {
    assert.equal(out[key].props.background, "#000000");
  }
  // Small 单条撑满正方形内区（不再只占 58%）
  assert.equal(out.small.children.length, 1);
  assert.ok(out.small.children[0].props.height >= 120, `small 单条高=${out.small.children[0].props.height}`);
  // Medium 单条 1×1 撑满全高（不再被除 2 砍半）
  assert.equal(out.medium.children.length, 1);
  assert.ok(out.medium.children[0].children[0].props.height >= 120, `medium 单条高=${out.medium.children[0].children[0].props.height}`);
  // Large 单条 1×1 撑满 header 下方区域
  assert.equal(out.large.children.length, 2);
  assert.ok(out.large.children[1].children[0].props.height >= 260, `large 单条高=${out.large.children[1].children[0].props.height}`);
});

test("双条目时 Small 上下均分两块面板、Medium 左右满高，且在预算内", () => {
  const state = getState();
  state.hidden = new Set();
  state.windowMode = "both";
  state.providers = [worstProvider("claude", "Claude")];

  const out = widget(["small", "medium", "large"]);
  assert.ok(bytesOf(out) <= BUDGET, `双条 catalog ${(bytesOf(out) / 1024).toFixed(1)} KiB 超过预算`);
  // Small 2 条：两行等高 LEDPanel
  assert.equal(out.small.children.length, 2);
  assert.equal(out.small.children[0].type, "Row");
  assert.equal(out.small.children[1].type, "Row");
  // Medium 2 条：1 行 × 2 列满高
  assert.equal(out.medium.children.length, 1);
  assert.equal(out.medium.children[0].children.length, 2);
  assert.ok(out.medium.children[0].children[0].props.height >= 120);
  // Large 2 条：header + 2 行 × 1 列
  assert.equal(out.large.children.length, 3);
});

test("没有任何可用源时三档都是占位树", () => {
  const state = getState();
  state.hidden = new Set();
  state.providers = [];

  const out = widget(["small", "medium", "large"]);
  for (const key of ["small", "medium", "large"]) {
    assert.equal(out[key]?.type, "Column");
    assert.equal(out[key].children[0].props.text, "NO DATA");
  }
});

test("所有订阅（含 Gemini / Grok / 中转站）均可自定义颜色并支持重置", () => {
  resetLook();
  const gemini = worstProvider("gemini", "Gemini");
  const relay = { ...worstProvider("relay:demo", "Demo Relay"), kind: "relay" };
  const defaultGem = providerColor(gemini);
  const defaultRelay = providerColor(relay);

  setLookColor("gemini", "#38ff6b");
  setLookColor("relay:demo", "#ed29c2");
  assert.equal(providerColor(gemini), "#38ff6b");
  assert.equal(providerColor(relay), "#ed29c2");

  resetLook();
  assert.equal(providerColor(gemini), defaultGem);
  assert.equal(providerColor(relay), defaultRelay);
});
