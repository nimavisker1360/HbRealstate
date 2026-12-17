import { createHash } from "node:crypto";

export class DiscoveryError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export function check(ok, message = "Invalid input", status = 400) {
  if (!ok) throw new DiscoveryError(message, status);
}
export const hash = (value) => createHash("sha256").update(value).digest("hex");
export const dayKey = (now = new Date()) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(now);
export const DAY = 86400000;

export const stageModels = {
  screening: "gpt-6-luna",
  advanced: "gpt-6.3-astra",
};
export const modes = ["hybrid", "screening", "advanced", "disabled"];
export function config(env = process.env) {
  const limit = (key, fallback, max) => {
    if (env[key] === undefined) return fallback;
    const n = Number(env[key]);
    return Number.isSafeInteger(n) && n >= 0 ? Math.min(max, n) : 0;
  };
  const daily = limit("SERPAPI_DAILY_LIMIT", 7, 98),
    days = limit("HB_PILOT_DAYS", 14, 14);
  // Ignore retired defaults from legacy installations. Never retry with another model.
  const legacy = env.HB_AI_MODEL;
  const model =
    env.HB_AI_SCREENING_MODEL ||
    (legacy && !/^gpt-4o-mini(?:-|$)/.test(legacy)
      ? legacy
      : stageModels.screening);
  const budget = Number(env.HB_AI_MONTHLY_BUDGET_USD ?? 5);
  const mode = env.HB_AI_MODE ?? "hybrid";
  return {
    daily,
    days,
    total: Math.min(98, days * daily),
    monthly: limit("SERPAPI_MONTHLY_LIMIT", 240, 100000),
    enabled: env.SERPAPI_ENABLED === "true" && !!env.SERPAPI_API_KEY,
    cron: env.HB_CRON_ENABLED === "true" && !!env.CRON_SECRET,
    ai: env.HB_AI_ENABLED === "true" && !!env.OPENAI_API_KEY,
    model,
    advancedModel: env.HB_AI_ADVANCED_MODEL || stageModels.advanced,
    mode: modes.includes(mode) ? mode : "disabled",
    threshold: Math.max(50, limit("HB_AI_ADVANCED_THRESHOLD", 75, 100)),
    screeningLimit: limit("HB_AI_DAILY_SCREENING_LIMIT", 20, 1000),
    advancedLimit: limit("HB_AI_DAILY_ADVANCED_LIMIT", 5, 1000),
    budget: Number.isFinite(budget) ? Math.min(5, Math.max(0, budget)) : 0,
  };
}

async function request(path, params, key, send) {
  check(key, "SerpApi key missing", 503);
  try {
    const url = new URL("https://serpapi.com/" + path + ".json");
    url.search = new URLSearchParams({ ...params, api_key: key });
    const res = await send(url, {
      signal: AbortSignal.timeout(path === "account" ? 4000 : 11000),
      redirect: "error",
    });
    check(
      res.status !== 401 && res.status !== 403,
      "SerpApi key rejected",
      502,
    );
    check(res.ok, "SerpApi unavailable", 502);
    const data = await res.json();
    check(
      !data.error &&
        (!data.search_metadata || data.search_metadata.status === "Success"),
      "SerpApi request failed",
      502,
    );
    return data;
  } catch (e) {
    if (e instanceof DiscoveryError) throw e;
    throw new DiscoveryError("SerpApi unavailable or timed out", 502);
  }
}

const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
export async function account(key = process.env.SERPAPI_API_KEY, send = fetch) {
  const a = await request("account", {}, key, send);
  const remaining = count(a.total_searches_left) ?? count(a.plan_searches_left);
  check(remaining !== null, "No provider balance returned", 502);
  return {
    status: "Connected",
    plan:
      typeof a.plan_name === "string" && !a.plan_name.includes(key)
        ? a.plan_name.slice(0, 60)
        : null,
    allowance: count(a.searches_per_month),
    remaining,
    used: count(a.this_month_usage),
    renewal: /^\d{4}-\d{2}-\d{2}$/.test(a.plan_renewal_date)
      ? a.plan_renewal_date
      : null,
    checkedAt: new Date(),
  };
}
export async function search(params) {
  const data = await request(
    "search",
    params,
    process.env.SERPAPI_API_KEY,
    fetch,
  );
  const rows =
    params.engine === "google_maps" ? data.local_results : data.organic_results;
  return Array.isArray(rows) ? rows.slice(0, 20) : [];
}
