// 点阵网格：每个格子一个四值状态。纯数据，无宿主依赖。
import { clamp } from "es-toolkit/math";
//   0 熄灭背景点 · 1 填充点（用量底色）· 2 文字点 · 3 次要文字点（倒计时等）
import { glyph, textWidth, GLYPH_HEIGHT } from "./glyphs.js";

export const OFF = 0;
export const FIELD = 1;
export const TEXT = 2;
export const DIM = 3;

export class Grid {
  constructor(cols, rows) {
    this.cols = cols;
    this.rows = rows;
    this.cells = new Uint8Array(cols * rows);
  }

  set(x, y, v) {
    if (x >= 0 && y >= 0 && x < this.cols && y < this.rows) this.cells[y * this.cols + x] = v;
    return this;
  }

  get(x, y) {
    return x >= 0 && y >= 0 && x < this.cols && y < this.rows ? this.cells[y * this.cols + x] : OFF;
  }

  /** 用量底色从左边缘填到 round(frac × cols) 列，整行高。 */
  fill(frac) {
    const n = Math.round(clamp(frac, 0, 1) * this.cols);
    for (let x = 0; x < n; x++) for (let y = 0; y < this.rows; y++) this.set(x, y, FIELD);
    return this;
  }

  /** 逐字符绘制点阵文字，字间固定 1 点（×k）间隔。 */
  draw(text, x, y, k = 1, v = TEXT) {
    let cx = x;
    for (const ch of String(text)) {
      const g = glyph(ch);
      for (let r = 0; r < GLYPH_HEIGHT; r++) {
        const line = g[r];
        for (let c = 0; c < line.length; c++) {
          if (line[c] !== "#") continue;
          for (let sy = 0; sy < k; sy++) for (let sx = 0; sx < k; sx++) this.set(cx + c * k + sx, y + r * k + sy, v);
        }
      }
      cx += (g[0].length + 1) * k;
    }
    return this;
  }

  /** 在 [lo, hi) 区间内水平居中。 */
  center(text, y, k = 1, v = TEXT, lo = 0, hi = this.cols) {
    return this.draw(text, lo + Math.max(0, Math.floor((hi - lo - textWidth(text, k)) / 2)), y, k, v);
  }

  /** 右对齐到 xRight（不含）。 */
  right(text, xRight, y, k = 1, v = TEXT) {
    return this.draw(text, xRight - textWidth(text, k), y, k, v);
  }
}
