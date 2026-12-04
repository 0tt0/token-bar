// LED 核心单测：字模、网格、时间口径、配色、页面预算、窄布局。node --test test/
import test from "node:test";
import assert from "node:assert/strict";

import { GLYPHS, textWidth, GLYPH_HEIGHT } from "../src/led/glyphs.js";
import { Grid, OFF, FIELD, TEXT, DIM } from "../src/led/grid.js";
import { usedNow, percentText, fillFraction, timeLeft, fitTime, countdown } from "../src/led/time.js";
import { baseColor, fillColor, RED, LEVEL_COLORS, EXTRA_COLORS, dotSize } from "../src/led/theme.js";
import { rgba, budget, withinBudget, MAX_COMMANDS, MAX_POINTS } from "../src/led/paint.js";
import { drawPage, pageRows, pageDot, COLS, ROWS, BIG } from "../src/led/page.js";
import { lineGrid, panelGrid, barSvg, ringSvg, litCount, abbr, shortName, abbreviateTitle } from "../src/led/surfaces.js";
import { gridSvg, keySvg } from "../src/led/svg.js";

const NOW = 1_792_167_244; // 固定时钟，避免测试随时间抖动

test("字模：47 个字形，全部 7 行且行宽一致", () => {
  assert.equal(GLYPH_HEIGHT, 7);
  assert.equal(Object.keys(GLYPHS).length, 47);
  for (const [ch, rows] of Object.entries(GLYPHS)) {
    assert.equal(rows.length, 7, `${ch} 行数`);
    for (const row of rows) assert.equal(row.length, rows[0].length, `${ch} 行宽不一致`);
  }
});

test("字模：宽度与文本宽度", () => {
  assert.equal(GLYPHS[":"][0].length, 2);
  assert.equal(GLYPHS["."][0].length, 1);
  assert.equal(GLYPHS[","][0].length, 2);
  assert.equal(GLYPHS[" "][0].length, 3);
  assert.equal(GLYPHS["A"][0].length, 5);
  assert.equal(GLYPHS["∞"][0].length, 7);
  assert.equal(textWidth("5H"), 11);
  assert.equal(textWidth("100%", BIG), 46);
  assert.equal(textWidth("6D8H", BIG), 46);
  assert.equal(textWidth("A", 2), 10);
  assert.equal(textWidth(""), 0);
});

test("字模：小写回落到大写，未知字符回落空格", () => {
  const g = new Grid(10, 7).draw("aZ", 0, 0);
  assert.equal(g.get(0, 0), OFF); // "A" 第一行第一列是熄灭点
  assert.equal(g.get(1, 0), TEXT);
  const h = new Grid(5, 7).draw("€", 0, 0);
  assert.equal([...h.cells].every((v) => v === OFF), true);
});

test("Grid.fill：四舍五入到列数，并 clamp 到 0–100%", () => {
  const cols = (frac) => {
    const g = new Grid(68, 4).fill(frac);
    let n = 0;
    for (let x = 0; x < 68; x++) if (g.get(x, 0) === FIELD) n++;
    return n;
  };
  assert.equal(cols(0), 0);
  assert.equal(cols(0.5), 34);
  assert.equal(cols(0.73), 50);
  assert.equal(cols(1), 68);
  assert.equal(cols(1.4), 68);
  assert.equal(cols(-0.3), 0);
  assert.equal(cols(0.004), 0);
});

test("Grid：center / right 对齐", () => {
  const c = new Grid(68, 7).center("5H", 0);
  // 11 列宽，居中起点 = floor((68-11)/2) = 28
  assert.equal(c.get(27, 0), OFF);
  assert.equal(c.get(28, 0), TEXT);
  const r = new Grid(68, 7).right("5H", 65, 0);
  assert.equal(r.get(54, 0), TEXT);
  assert.equal(r.get(65, 0), OFF);
});

test("已重置的窗口强制归零", () => {
  assert.equal(usedNow({ usedPercent: 73, resetsAt: NOW + 100 }, NOW), 73);
  assert.equal(usedNow({ usedPercent: 73, resetsAt: NOW - 1 }, NOW), 0);
  assert.equal(usedNow({ usedPercent: 73, resetsAt: NOW }, NOW), 0);
  assert.equal(usedNow({ usedPercent: 73 }, NOW), 73);
  assert.equal(usedNow(null, NOW), 0);
});

test("百分比：四舍五入，上限 999，不截断 100", () => {
  assert.equal(percentText(72.4), "72%");
  assert.equal(percentText(72.5), "73%");
  assert.equal(percentText(100), "100%");
  assert.equal(percentText(140), "140%");
  assert.equal(percentText(1200), "999%");
  assert.equal(fillFraction(140), 1);
  assert.equal(fillFraction(-5), 0);
});

test("时间格式：3:41 / 6D8H / 6D / OK / --:--", () => {
  const at = (s) => ({ resetsAt: NOW + s });
  assert.equal(timeLeft(at(3 * 3600 + 41 * 60), NOW), "3:41");
  assert.equal(timeLeft(at(59), NOW), "0:00");
  assert.equal(timeLeft(at(6 * 86400 + 8 * 3600), NOW), "6D8H");
  assert.equal(timeLeft(at(6 * 86400 + 8 * 3600), NOW, false), "6D");
  assert.equal(timeLeft(at(-1), NOW), "OK");
  assert.equal(timeLeft({ resetsAt: null }, NOW), "--:--");
  assert.equal(timeLeft(null, NOW), "--:--");
});

test("fitTime：52 列放不下长格式就降级", () => {
  const w = { resetsAt: NOW + 6 * 86400 + 22 * 3600 }; // "6D22H" k=2 → 58 列
  assert.equal(fitTime(w, NOW, 52, BIG), "6D");
  const w2 = { resetsAt: NOW + 6 * 86400 + 8 * 3600 }; // "6D8H" k=2 → 46 列
  assert.equal(fitTime(w2, NOW, 52, BIG), "6D8H");
});

test("countdown：行外等宽倒计时（只有未来才倒计时，其余 --:--）", () => {
  assert.equal(countdown({ resetsAt: NOW + 3 * 3600 + 53 * 60 + 56 }, NOW), "3:53:56");
  assert.equal(countdown({ resetsAt: NOW + 4 * 86400 + 12 * 3600 }, NOW), "4D 12H");
  // 上游 NotchCountdown：已重置与无 resetsAt 都是 "--:--"（点阵屏那边才是 "OK"）
  assert.equal(countdown({ resetsAt: NOW - 1 }, NOW), "--:--");
  assert.equal(countdown({ resetsAt: null }, NOW), "--:--");
  assert.equal(countdown(null, NOW), "--:--");
});

test("配色：身份色、85% 变红、按用量着色", () => {
  assert.equal(baseColor("claude"), "#9e5cff");
  assert.equal(baseColor("codex"), "#33d9f2");
  assert.ok(EXTRA_COLORS.includes(baseColor("relay:abc")));
  assert.equal(baseColor("relay:abc"), baseColor("relay:abc"));
  assert.equal(fillColor("#9e5cff", 84.9), "#9e5cff");
  assert.equal(fillColor("#9e5cff", 85), RED);
  assert.equal(fillColor("#9e5cff", 90, { warnRed: false }), "#9e5cff");
  assert.equal(fillColor("#9e5cff", 59, { levelColors: true }), LEVEL_COLORS.low);
  assert.equal(fillColor("#9e5cff", 60, { levelColors: true }), LEVEL_COLORS.mid);
  assert.equal(fillColor("#9e5cff", 85, { levelColors: true }), LEVEL_COLORS.high);
});

test("点径：圆点 0.84、方点 0.78", () => {
  assert.ok(Math.abs(dotSize(10, true) - 8.4) < 1e-9);
  assert.ok(Math.abs(dotSize(10, false) - 7.8) < 1e-9);
});

test("rgba：8 位 hex", () => {
  assert.equal(rgba("#9e5cff", 0.62), "#9e5cff9e");
  assert.equal(rgba("#ffffff", 0), "#ffffff00");
  assert.equal(rgba("#ffffff", 1), "#ffffffff");
  assert.equal(rgba("#ffffff", 2), "#ffffffff");
});

test("页面：单窗口 31 行、双窗口 14+3+14 行，123 列", () => {
  assert.equal(COLS.total, 123);
  assert.equal(COLS.left + COLS.gap + COLS.right, COLS.total);
  assert.equal(pageRows(1), ROWS.full);
  assert.equal(pageRows(2), ROWS.band * 2 + ROWS.gap);
  assert.equal(pageDot(492, 31), 4);
  assert.equal(pageDot(492, 31, 62), 2);
  assert.equal(pageDot(10, 31), 1);
});

test("页面：单窗口命令在预算内，且右块从第 71 列开始", () => {
  const page = drawPage({
    width: 492,
    windows: [{ label: "5h", usedPercent: 73, resetsAt: NOW + 3 * 3600 }],
    name: "claude",
    color: "#9e5cff",
    now: NOW,
  });
  assert.equal(page.height, 4 * 31);
  assert.ok(withinBudget(page.commands), `预算 ${JSON.stringify(budget(page.commands))}`);
  // 右块第一列的 x 应等于 (68 + 3) × dot
  const rightX = (COLS.left + COLS.gap) * page.dot;
  assert.ok(page.commands.some((c) => c.op === "circle" && Math.abs(c.x - (rightX + page.dot * 0.42)) < 0.01));
});

test("页面：最坏情况（100% 填充 + 双窗口）仍在预算内", () => {
  for (const windows of [
    [{ label: "5h", usedPercent: 100, resetsAt: NOW + 3600 }],
    [
      { label: "5h", usedPercent: 100, resetsAt: NOW + 3600 },
      { label: "7d", usedPercent: 100, resetsAt: NOW + 86400 },
    ],
  ]) {
    const page = drawPage({ width: 492, windows, name: "codex", color: "#33d9f2", now: NOW, theme: { glow: 2 } });
    const b = budget(page.commands);
    assert.ok(b.commands <= MAX_COMMANDS, `命令 ${b.commands}`);
    assert.ok(b.points <= MAX_POINTS, `points ${b.points}`);
  }
});

test("页面：无窗口显示 -- 与 OFF/LINE，已重置显示 OK/NEW", () => {
  const empty = drawPage({ width: 492, windows: [], name: "claude", color: "#9e5cff", now: NOW });
  assert.ok(withinBudget(empty.commands));
  const reset = drawPage({
    width: 492,
    windows: [{ label: "5h", usedPercent: 80, resetsAt: NOW - 10 }],
    name: "claude",
    color: "#9e5cff",
    now: NOW,
  });
  assert.ok(withinBudget(reset.commands));
  // 已重置 → 填充列数为 0：不应出现任何 field 色（0.62 alpha）圆点
  const fieldDots = reset.commands.filter((c) => c.op === "circle" && c.color === rgba("#9e5cff", 0.62));
  assert.equal(fieldDots.length, 0);
});

test("页面：余额型不填充，大字放不下时降级", () => {
  const page = drawPage({ width: 492, balance: { text: "$1234.56" }, name: "relay", color: "#59d973", now: NOW });
  assert.ok(withinBudget(page.commands));
  const fieldDots = page.commands.filter((c) => c.op === "circle" && c.color === rgba("#59d973", 0.62));
  assert.equal(fieldDots.length, 0);
});

test("页面：≥85% 的填充色变红", () => {
  const page = drawPage({
    width: 492,
    windows: [{ label: "5h", usedPercent: 90, resetsAt: NOW + 3600 }],
    name: "claude",
    color: "#9e5cff",
    now: NOW,
  });
  assert.ok(page.commands.some((c) => c.color === rgba(RED, 0.62)));
});

test("窄行：名称放不下用缩写，百分比右对齐", () => {
  // 不填充时名称区才全是文字点；42% 时左侧是填充点
  const { grid, pct } = lineGrid({ cols: 46, rows: 9, name: "claude", win: { label: "5h", usedPercent: 0 }, now: NOW, showWindow: true });
  assert.equal(pct, 0);
  assert.equal(grid.rows, 9);
  assert.equal(grid.get(3, 1), TEXT); // "CL" 的 C 第一行第二列是点亮笔画
  assert.equal(grid.get(44, 4), OFF); // 右边界留 2 列
  // 填充 42%：前 19 列是填充点，名称叠在上面
  const filled = lineGrid({ cols: 46, rows: 9, name: "claude", win: { label: "5h", usedPercent: 42 }, now: NOW });
  assert.equal(filled.grid.get(2, 1), FIELD);
  assert.equal(filled.pct, 42);
  // 窄行：百分比占满后名称放不下就整个不画
  const narrow = lineGrid({ cols: 20, rows: 9, name: "claude", win: { label: "5h", usedPercent: 10 }, now: NOW });
  assert.equal(narrow.grid.get(2, 1), OFF);
});

test("Widget 面板：行数 ≥ 14 + 7k（富余高度填满），k 由点径决定", () => {
  const big = panelGrid({ width: 150, height: 150, title: "CL 5H", win: { label: "5h", usedPercent: 74, resetsAt: NOW + 960 }, now: NOW });
  assert.ok(big.rows >= 14 + 7 * big.k, `rows=${big.rows} k=${big.k}`);
  assert.ok(big.k >= 1 && big.k <= 3);
  assert.ok(big.dot >= 1);
  const small = panelGrid({ width: 60, height: 40, title: "CL 5H", win: { usedPercent: 10 }, now: NOW });
  assert.ok(small.k <= big.k);
});

test("Widget 面板：标题放不下就缩写，时间只在放得下时画", () => {
  const wide = panelGrid({ width: 150, height: 150, title: "CL 5H", win: { label: "5h", usedPercent: 74, resetsAt: NOW + 960 }, now: NOW });
  assert.equal(wide.grid.get(3, 2), TEXT); // 标题「CL 5H」在左上（C 的第一行第二列是点亮笔画）
  // 无窗口：不画时间，百分比显示 "--"
  const none = panelGrid({ width: 150, height: 150, title: "CL 5H", win: null, now: NOW });
  assert.ok([...none.grid.cells].every((v) => v !== DIM));
  assert.equal(abbreviateTitle("CLAUDE 5H"), "CL 5H");
  assert.equal(abbreviateTitle("GEMINI 2.5-PRO"), "GE 2.5-PRO");
  assert.equal(abbreviateTitle("CX 7D"), "CX 7D");
});

test("菜单栏：LED 条与 12 点环 SVG 不超 2048 字节", () => {
  for (const lit of [0, 5, 10]) {
    const svg = barSvg(lit);
    assert.ok(new TextEncoder().encode(svg).length <= 2048);
    assert.equal((svg.match(/<circle/g) || []).length, 10);
  }
  for (const lit of [0, 6, 12]) {
    const svg = ringSvg(lit);
    assert.ok(new TextEncoder().encode(svg).length <= 2048);
    assert.equal((svg.match(/<circle/g) || []).length, 12);
  }
});

test("点亮点数：四舍五入并夹在 0..total（上游没有「至少亮 1 点」的下限）", () => {
  assert.equal(litCount(0, 10), 0);
  assert.equal(litCount(42, 10), 4);
  assert.equal(litCount(100, 10), 10);
  assert.equal(litCount(140, 10), 10);
  assert.equal(litCount(-5, 10), 0);
  // 0 < pct < 5% 时上游是 0 点（round(0.04) = 0），我方之前多亮了 1 点
  assert.equal(litCount(3, 10), 0);
  assert.equal(litCount(3, 12), 0);
  assert.equal(litCount(6, 12), 1);
  assert.equal(litCount(null, 10), 0);
});

test("缩写与短名", () => {
  assert.equal(shortName("claude"), "CLAUDE");
  assert.equal(shortName("OpenRouter"), "OPENROUT");
  assert.equal(abbr("claude"), "CL");
  assert.equal(abbr("codex"), "CX");
  assert.equal(abbr("my relay"), "MY");
});

test("gridSvg / keySvg：多色与单色", () => {
  const g = new Grid(4, 2).fill(0.5).draw("A", 0, 0);
  const color = gridSvg(g, { dot: 4, color: "#9e5cff" });
  assert.ok(color.includes("#9e5cff9e") || color.includes("#9e5cff"));
  const mono = gridSvg(g, { dot: 4, mono: true });
  assert.ok(mono.includes("currentColor"));
  assert.ok(!mono.includes("#9e5cff"));
  const key = keySvg(new Grid(5, 7).draw("A", 0, 0), { dot: 1.8, color: "#9e5cff" });
  assert.ok(key.includes("#9e5cff"));
  assert.ok(key.includes("stroke-linecap=\"round\""));
  const off = keySvg(new Grid(5, 7).draw("A", 0, 0), { dot: 1.8, on: false });
  assert.ok(off.includes("stroke-opacity"));
  // path 压缩后体积应远小于逐点 <circle>
  const big = gridSvg(new Grid(50, 35).fill(0.5), { dot: 2.3, color: "#9e5cff" });
  assert.ok(big.length < 60_000, `SVG ${big.length} 字节`);
});

test("DIM：次要文字点与主文字点区分", () => {
  const g = new Grid(6, 7).draw("5H", 0, 0, 1, DIM);
  assert.ok([...g.cells].includes(DIM));
  assert.ok(![...g.cells].includes(TEXT));
});
