// 中转站增删改：持久化 + 动态网络授权。纯动作层，不碰 UI 状态，失败返回错误文案。
// 调用方（设置页）负责展示错误与刷新。动态授权必须发生在同步的用户激活里，
// 所以这几个函数只能由按钮 onClick 直接调用。
import {
  loadRelayConfigs, saveRelayConfigs, readRelayTokens, writeRelayTokens,
  normalizeRelayUrl, normalizeRelayPath, newRelayId, detectRelaySiteName, STATIC_ORIGINS,
} from "./api/relay/index.js";
import { requestNetwork, revokeNetwork } from "./host.js";

/** @returns {Promise<{ok: true} | {ok: false, error: string}>} */
export const saveRelay = async (draft) => {
  const parsed = normalizeRelayUrl(draft.baseUrl, draft.type);
  if (!parsed) return { ok: false, error: "Enter a valid http(s) relay URL" };

  const tokens = readRelayTokens();
  const token = String(draft.token ?? "").trim() || tokens[draft.id] || "";
  if (!token) return { ok: false, error: "API key is required" };

  if (!STATIC_ORIGINS.has(parsed.origin)) {
    const granted = await requestNetwork(parsed.origin, parsed.isHttp).catch(() => false);
    if (!granted) return { ok: false, error: `Network access to ${parsed.origin} was denied` };
  }

  const id = draft.id ?? newRelayId();
  const name = String(draft.name ?? "").trim() || (await detectRelaySiteName(parsed.baseUrl, draft.type)) || "";
  const config = {
    id,
    type: draft.type,
    name,
    baseUrl: parsed.baseUrl,
    path: normalizeRelayPath(draft.path ?? "", draft.type),
    userId: String(draft.userId ?? "").trim(),
  };
  // 先存密钥再存配置：中途失败时不会留下一个没有 key 的中转站
  try {
    await writeRelayTokens({ ...tokens, [id]: token });
  } catch (error) {
    return { ok: false, error: error?.message ?? String(error) };
  }
  saveRelayConfigs([...loadRelayConfigs().filter((r) => r.id !== id), config]);
  return { ok: true };
};

/** @returns {Promise<{ok: true}>} 删除失败不阻塞（配置与密钥尽力清理） */
export const removeRelay = async (id) => {
  const relays = loadRelayConfigs();
  const target = relays.find((r) => r.id === id);
  const rest = relays.filter((r) => r.id !== id);
  saveRelayConfigs(rest);

  const tokens = readRelayTokens();
  delete tokens[id];
  await writeRelayTokens(tokens).catch(() => {});

  // 同一 origin 不再被任何中转站使用时回收授权
  if (target) {
    const origin = normalizeRelayUrl(target.baseUrl, target.type)?.origin;
    const shared = rest.some((r) => normalizeRelayUrl(r.baseUrl, r.type)?.origin === origin);
    if (origin && !STATIC_ORIGINS.has(origin) && !shared) await revokeNetwork(origin);
  }
  return { ok: true };
};
