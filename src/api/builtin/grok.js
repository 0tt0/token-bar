// Grok：~/.grok/auth.json + cli-chat-proxy 计费接口。
import { readJSONFile } from "../../host.js";
import { requestJSON, asNumber, asText, asSeconds, asPercent } from "../http.js";
import { makeProvider, makeWindow } from "../model.js";
import { NAMES, USAGE_URLS, PATHS } from "./meta.js";

export const fetchGrok = async () => {
  const file = await readJSONFile(PATHS.grok);
  let entry;
  for (const [scope, value] of Object.entries(file)) {
    if (!value || typeof value !== "object") continue;
    if (!asText(value.key)) continue;
    if (scope.startsWith("https://auth.x.ai") || scope.includes("/sign-in")) entry = value;
  }
  const access = asText(entry?.key);
  if (!access) throw new Error("Incomplete Grok credentials — run `grok` to sign in");
  const expiry = asSeconds(entry?.expires_at);
  if (expiry && expiry < Math.round(Date.now() / 1000)) throw new Error("Session expired");
  const data = await requestJSON("https://cli-chat-proxy.grok.com/v1/billing?format=credits", {
    headers: { Authorization: `Bearer ${access}`, "X-XAI-Token-Auth": "xai-grok-cli", Accept: "application/json" },
  });
  const config = data.config ?? {};
  const used = asNumber(config.creditUsagePercent);
  if (used === undefined) throw new Error("Grok returned no quota data");
  const period = config.currentPeriod ?? {};
  const start = asSeconds(period.start);
  const end = asSeconds(period.end) ?? asSeconds(config.billingPeriodEnd);
  const rawPlan = asText(config.subscriptionTier) ?? asText(data.subscriptionTier);
  const plan = rawPlan
    ? rawPlan.replace(/^grok[_-]?/i, "").split(/[_-]+/).filter(Boolean).map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join(" ") || "Grok"
    : undefined;
  const span = start && end && end > start ? end - start : undefined;
  return makeProvider({
    id: "grok",
    kind: "builtin",
    name: NAMES.grok,
    url: USAGE_URLS.grok,
    plan,
    windows: [makeWindow({ id: "period", usedPercent: asPercent(used), resetsAt: end, span, name: "Cycle" })],
  });
};
