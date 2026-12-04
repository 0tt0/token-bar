// 内置源：统一出口 + 失败不抛的装载器。
import { fetchClaude } from "./claude.js";
import { fetchCodex } from "./codex.js";
import { fetchGemini } from "./gemini.js";
import { fetchGrok } from "./grok.js";
import { BUILTIN_IDS, NAMES, USAGE_URLS, HINTS } from "./meta.js";
import { failedProvider } from "../model.js";

export * from "./meta.js";

const FETCHERS = { claude: fetchClaude, codex: fetchCodex, gemini: fetchGemini, grok: fetchGrok };

/** 取一个内置源；失败时返回带 status 的占位 provider，不抛。 */
export const loadBuiltin = async (id, options = {}) => {
  try {
    return await FETCHERS[id](options);
  } catch (error) {
    return failedProvider({ id, kind: "builtin", name: NAMES[id], url: USAGE_URLS[id], hint: HINTS[id] }, error);
  }
};

export const loadAllBuiltins = (options = {}) =>
  Promise.all(BUILTIN_IDS.map((id) => loadBuiltin(id, options)));
