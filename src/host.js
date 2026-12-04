// 宿主能力封装：所有 $metrix 调用集中在这里，方便降级与构建期审计。
// 约定：宿主没有的能力一律返回 null / false，绝不抛，调用方按「不可用」处理。

const m = () => (typeof $metrix === "undefined" ? null : $metrix);

/** 读已授权的 UTF-8 文件；宿主缺失或读不到时抛，由调用方归类为 missing。 */
export const readFileText = async (path) => {
  const host = m();
  if (host && typeof host.readFile === "function") {
    const text = await host.readFile(path);
    if (!text || !text.trim()) throw new Error(`空文件：${path}`);
    return text;
  }
  if (host && host.files && typeof host.files.read === "function") {
    const bytes = await host.files.read(path, { length: 1_048_576 });
    if (!bytes || !bytes.length) throw new Error(`空文件：${path}`);
    return new TextDecoder().decode(bytes);
  }
  throw new Error(`ENOENT: ${path}`);
};

export const readJSONFile = async (path) => JSON.parse(await readFileText(path));

/** 同步读 secret input；未声明或未设置时返回空串。 */
export const secret = (name) => {
  const host = m();
  if (!host || typeof host.secret !== "function") return "";
  try {
    return host.secret(name) ?? "";
  } catch {
    return "";
  }
};

export const setSecret = async (name, value) => {
  const host = m();
  if (!host || typeof host.setSecret !== "function") throw new Error("当前 Metrix.Bar 版本不支持保存密钥");
  await host.setSecret(name, value);
};

export const deleteSecret = async (name) => {
  const host = m();
  if (host && typeof host.deleteSecret === "function") await host.deleteSecret(name);
};

/** 读 macOS 钥匙串条目；非 macOS 或未授权时返回 null。 */
export const readCredential = async (service, account) => {
  const host = m();
  if (!host || typeof host.readCredential !== "function") return null;
  if (host.platform && host.platform !== "darwin") return null;
  try {
    const item = await host.readCredential(service, account);
    return item && item.trim() ? item : null;
  } catch {
    return null;
  }
};

export const caniuse = async (name) => {
  const host = m();
  if (!host || typeof host.caniuse !== "function") return false;
  try {
    return Boolean(await host.caniuse(name));
  } catch {
    return false;
  }
};

/** 异步改了状态后请求重渲染。 */
export const invalidate = () => {
  const host = m();
  if (host && typeof host.invalidate === "function") host.invalidate();
};

/** 动态网络授权（必须在同步的用户激活内调用）。 */
export const requestNetwork = async (origin, allowHttp = false) => {
  const host = m();
  if (!host || !host.permissions || typeof host.permissions.request !== "function") {
    throw new Error("当前 Metrix.Bar 版本不支持按需授权");
  }
  const result = await host.permissions.request({
    network: [{ origin, fromURL: true, ...(allowHttp ? { allowHTTP: true } : {}) }],
  });
  return Boolean(result && result.granted);
};

export const revokeNetwork = async (origin) => {
  const host = m();
  if (!host || !host.permissions || typeof host.permissions.revoke !== "function") return;
  try {
    await host.permissions.revoke({ network: [origin] });
  } catch {
    // 撤销失败不影响主流程：静态权限仍在，动态授权残留由用户在设置里清理
  }
};

export const platform = () => m()?.platform ?? "darwin";
export const userName = () => m()?.userName ?? "";
export const timeZone = () => m()?.timeZone ?? "UTC";
export const appLocale = () => m()?.app?.locale ?? "en";

/** 系统通知（80% / 95% / reset）。 */
export const notify = (title, body, tag) => {
  if (typeof Notification === "undefined") return null;
  try {
    return new Notification(title, { body, tag, group: "token-bar" });
  } catch {
    return null;
  }
};

export const openURL = (url) => {
  const host = m();
  if (host && typeof host.openURL === "function") host.openURL(url);
};

export const togglePanel = () => {
  const host = m();
  if (host && typeof host.togglePanel === "function") host.togglePanel();
};

export const openSettings = async (section) => {
  const host = m();
  if (!host || !host.settings || typeof host.settings.open !== "function") return false;
  try {
    await host.settings.open(section ? { section } : undefined);
    return true;
  } catch {
    return false;
  }
};

/** 独立窗口置顶（Mini 浮窗的「始终在最前」）。返回是否真的生效。 */
export const setAlwaysOnTop = async (value) => {
  const host = m();
  if (!host || !host.panel || typeof host.panel.setAlwaysOnTop !== "function") return false;
  try {
    const state = await host.panel.setAlwaysOnTop(Boolean(value));
    return Boolean(state?.alwaysOnTopEffective ?? state?.alwaysOnTop);
  } catch {
    return false;
  }
};

/** 当前面板状态（open / mode / alwaysOnTop…）；宿主不支持时返回 null。 */
export const panelState = async () => {
  const host = m();
  if (!host || !host.panel || typeof host.panel.state !== "function") return null;
  try {
    return await host.panel.state();
  } catch {
    return null;
  }
};

export const schedule = (ms) => {
  const host = m();
  if (!host || typeof host.schedule !== "function") return;
  try {
    host.schedule(ms);
  } catch {
    // Playground / 旧宿主会抛：沿用 <bar refresh>
  }
};
