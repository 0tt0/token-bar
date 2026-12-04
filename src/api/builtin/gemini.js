// Gemini：~/.gemini/oauth_creds.json + cloudcode-pa 配额接口。
import { readJSONFile } from "../../host.js";
import { requestJSON, asNumber, asText, asSeconds, asPercent } from "../http.js";
import { makeProvider, makeWindow } from "../model.js";
import { NAMES, USAGE_URLS, PATHS } from "./meta.js";

export const fetchGemini = async () => {
  const file = await readJSONFile(PATHS.gemini);
  const access = asText(file.access_token);
  if (!access) throw new Error("Incomplete Gemini credentials — run `gemini`");
  const expiry = asSeconds(file.expiry_date);
  if (expiry && expiry < Math.round(Date.now() / 1000)) throw new Error("Session expired");
  const headers = { Authorization: `Bearer ${access}`, "Content-Type": "application/json", Accept: "application/json" };
  let project = asText(file.project_id);
  let tier = "";
  try {
    const assist = await requestJSON("https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist", {
      method: "POST",
      headers,
      body: "{}",
    });
    const projectValue = assist.cloudaicompanionProject;
    if (typeof projectValue === "string") project = projectValue;
    else if (projectValue && typeof projectValue === "object") project = asText(projectValue.id) ?? project;
    tier = asText(assist.currentTier?.name) ?? asText(assist.currentTier?.id) ?? "";
  } catch {
    // 没有 tier 也能读配额
  }
  const quota = await requestJSON("https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota", {
    method: "POST",
    headers,
    body: JSON.stringify(project ? { project } : {}),
  });
  const buckets = Array.isArray(quota.buckets) ? quota.buckets : [];
  // 与 TokenBar 一致：按 family 聚合（pro / flash / lite），每族取最紧的那个桶，
  // 顺序与标签固定为 PRO / FL / LT；不属于这三个 family 的模型直接丢弃。
  const FAMILIES = [["pro", "PRO"], ["flash", "FL"], ["lite", "LT"]];
  const byFamily = new Map(FAMILIES.map(([key]) => [key, []]));
  for (const bucket of buckets) {
    const remaining = asNumber(bucket?.remainingFraction);
    const model = asText(bucket?.modelId);
    if (remaining === undefined || !model) continue;
    const family = /pro/i.test(model) ? "pro" : /flash/i.test(model) ? "flash" : /lite/i.test(model) ? "lite" : null;
    if (!family) continue;
    byFamily.get(family).push({ bucket, remaining });
  }
  const windows = [];
  for (const [family, label] of FAMILIES) {
    const list = byFamily.get(family);
    if (!list.length) continue;
    const tightest = list.reduce((a, b) => (b.remaining < a.remaining ? b : a));
    windows.push(
      makeWindow({
        id: `gemini-${family}`,
        usedPercent: asPercent((1 - tightest.remaining) * 100),
        resetsAt: asSeconds(tightest.bucket.resetTime),
        // 不传 span：标签要显示 family（PRO / FL / LT），而上游的 Gemini 窗口本来也没有固定周期口径
        name: label,
      }),
    );
  }
  if (!windows.length) throw new Error("Gemini returned no quota data");
  return makeProvider({ id: "gemini", kind: "builtin", name: NAMES.gemini, url: USAGE_URLS.gemini, plan: tier || undefined, windows });
};
