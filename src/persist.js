// localStorage 封装：小而同步的 UI 状态与配置。永不存 secret。
const memory = new Map();

const store = () => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

export const readText = (key, fallback = "") => {
  const s = store();
  if (!s) return memory.get(key) ?? fallback;
  try {
    const value = s.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
};

export const writeText = (key, value) => {
  const s = store();
  if (!s) {
    memory.set(key, value);
    return;
  }
  try {
    s.setItem(key, value);
  } catch {
    memory.set(key, value);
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
