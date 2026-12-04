// localStorage 封装：小的同步 UI 状态与配置。永不存 secret。
// Node 测试环境没有 localStorage，退回内存 Map。
const memory = new Map();
const store = (() => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
})();

export const readText = (key, fallback = "") => {
  if (!store) return memory.get(key) ?? fallback;
  const value = store.getItem(key);
  return value === null ? fallback : value;
};

export const writeText = (key, value) => {
  try {
    if (store) store.setItem(key, value);
    else memory.set(key, value);
  } catch {
    memory.set(key, value); // 配额满时退到内存，不打断渲染
  }
};

export const readJSON = (key, fallback) => {
  const raw = readText(key, "");
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
};

export const writeJSON = (key, value) => writeText(key, JSON.stringify(value));
