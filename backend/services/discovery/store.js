import { check, config, dayKey, DAY, hash } from "./provider.js";
import { weights, safeUrl } from "./analysis.js";
import { allocation, seeds, sources, permittedDomains } from "./templates.js";
import { policy, validatePolicy, ceiling, enabled } from "./hybrid.js";
import { randomUUID } from "node:crypto";

const names = {
  state: "HBDiscoverySettings",
  queries: "HBSearchQueries",
  jobs: "HBSearchJobs",
  results: "HBSearchOpportunities",
  reviews: "HBOpportunityReviews",
  inventory: "HBDiscoveryAvailability",
  partners: "HBBusinessPartners",
  ai: "HBAIUsage",
  logs: "HBActivityLogs",
  rates: "HBDiscoveryRates",
  liveRuns: "HBLiveDiscoveryRuns",
  liveQueries: "HBLiveDiscoveryQueries",
};
export function collections(db) {
  return {
    ...Object.fromEntries(
      Object.entries(names).map(([k, v]) => [k, db.collection(v)]),
    ),
    db,
  };
}
const initialized = new WeakMap();
export function init(db) {
  if (!initialized.has(db))
    initialized.set(
      db,
      setup(collections(db)).catch((e) => {
        initialized.delete(db);
        throw e;
      }),
    );
  return initialized.get(db);
}
export function cappedAllocation(cfg, requested = allocation) {
  const daily = { ...requested };
  let remaining = cfg.daily;
  for (const k of Object.keys(daily)) {
    daily[k] = Math.min(daily[k], remaining);
    remaining -= daily[k];
  }
  return daily;
}
export function defaults(cfg = config()) {
  return {
    allocation: cappedAllocation(cfg),
    weights,
    partners: false,
    domains: ["expat.com", "expatforum.com", "reddit.com", "facebook.com"],
    sources: Object.keys(sources),
    retention: 90,
    budget: cfg.budget,
    aiEnabled: true,
  };
}
async function setup(c) {
  await Promise.all([
    ...["jobs", "results", "ai", "reviews", "logs", "partners"].map((k) =>
      c[k].createIndex({ createdAt: -1 }),
    ),
    ...["jobs", "results", "ai"].map((k) =>
      c[k].createIndex({ status: 1, createdAt: 1 }),
    ),
    c.queries.createIndex({ enabled: 1, language: 1 }),
    c.liveQueries.createIndex({ position: 1, _id: 1 }),
    c.liveRuns.createIndex({ expires: 1 }, { expireAfterSeconds: 0 }),
    c.liveRuns.createIndex({ createdAt: -1 }),
    c.jobs.createIndex({ liveId: 1, createdAt: 1 }),
    c.results.createIndex({ liveId: 1, firstJob: 1 }),
    c.ai.createIndex({ liveId: 1, result: 1 }),
    c.results.createIndex({ fingerprint: 1 }),
    c.reviews.createIndex({ result: 1 }),
    c.rates.createIndex({ expires: 1 }, { expireAfterSeconds: 0 }),
    c.inventory.createIndex({ expires: 1 }, { expireAfterSeconds: 0 }),
  ]);
  await c.state.updateOne(
    { _id: "pilot" },
    {
      $setOnInsert: {
        settings: defaults(),
        version: 0,
        status: "Idle",
        total: 0,
      },
    },
    { upsert: true },
  );
  if (!(await current(c)).seeded) {
    await c.queries.bulkWrite(
      seeds.map((q) => ({
        updateOne: {
          filter: { _id: q._id },
          update: { $setOnInsert: q },
          upsert: true,
        },
      })),
    );
    await c.state.updateOne({ _id: "pilot" }, { $set: { seeded: true } });
  }
  return c;
}
export const current = (c) => c.state.findOne({ _id: "pilot" });
export const log = (c, actor, event, target = null) =>
  c.logs.insertOne({ createdAt: new Date(), actor, event, target });
export const statusOf = (s, now = new Date()) =>
  s.end && now >= s.end && s.status !== "Stopped" ? "Expired" : s.status;
export function validateSettings(s, cfg) {
  const number = (v, max = 1000) => Number.isFinite(v) && v >= 0 && v <= max;
  const entries = (obj, keys) =>
    Object.fromEntries(
      Object.keys(keys).map((k) => {
        check(Number.isInteger(obj?.[k]) && number(obj[k], 100));
        return [k, obj[k]];
      }),
    );
  const daily = entries(s.allocation, allocation);
  check(
    Object.values(daily).reduce((a, b) => a + b, 0) <= cfg.daily,
    "Allocation exceeds daily limit",
  );
  check(
    Array.isArray(s.sources) &&
      s.sources.every(
        (k) => typeof k === "string" && Object.hasOwn(sources, k),
      ),
  );
  check(
    Array.isArray(s.domains) &&
      s.domains.length > 0 &&
      s.domains.length <= 12 &&
      s.domains.every(
        (d) =>
          typeof d === "string" &&
          /^[a-z0-9.-]{3,90}$/.test(d) &&
          safeUrl("https://" + d),
      ),
  );
  check(
    !s.sources.includes("Public") || permittedDomains(s).length,
    "Add a permitted domain or disable Public",
  );
  check(
    typeof s.partners === "boolean" &&
      typeof s.aiEnabled === "boolean" &&
      Number.isInteger(s.retention) &&
      number(s.retention, 365) &&
      s.retention >= 1,
  );
  return {
    weights: entries(s.weights, weights),
    allocation: daily,
    domains: s.domains,
    sources: s.sources,
    partners: s.partners,
    retention: s.retention,
    ...validatePolicy(s, cfg),
  };
}
export async function transition(
  c,
  action,
  cfg = config(),
  now = new Date(),
  actor,
) {
  const from = {
    start: ["Idle"],
    pause: ["Running"],
    resume: ["Paused"],
    stop: ["Running", "Paused"],
  }[action];
  check(Array.isArray(from));
  const update = {
    status: {
      start: "Running",
      pause: "Paused",
      resume: "Running",
      stop: "Stopped",
    }[action],
  };
  if (action === "start") {
    check(
      cfg.enabled && cfg.total && cfg.monthly,
      "SerpApi is disabled or limits are zero",
    );
    Object.assign(update, {
      start: now,
      end: new Date(+now + cfg.days * DAY),
      cap: cfg.total,
      aiCap: cfg.days * (cfg.screeningLimit + cfg.advancedLimit),
      startedBy: actor,
    });
  }
  const result = await c.state.updateOne(
    {
      _id: "pilot",
      status: { $in: from },
      ...(action === "start" ? {} : { end: { $gt: now } }),
    },
    { $set: update },
  );
  check(result.modifiedCount, "Pilot state changed or expired", 409);
}
export async function limit(c, actor, max = 90) {
  const id = hash(actor + ":" + Math.floor(Date.now() / 60000));
  const r = await c.rates.findOneAndUpdate(
    { _id: id },
    {
      $inc: { n: 1 },
      $setOnInsert: { expires: new Date(Date.now() + 120000) },
    },
    { upsert: true, returnDocument: "after" },
  );
  check(r.n <= max, "Rate limit reached", 429);
}
export async function locked(c, run) {
  const owner = randomUUID();
  const lease = await c.state.findOneAndUpdate(
    { _id: "pilot", $or: [{ owner: null }, { until: { $lt: new Date() } }] },
    { $set: { owner, until: new Date(Date.now() + 90000) } },
    { returnDocument: "after" },
  );
  check(lease, "Another discovery job is running", 409);
  try {
    return await run(owner);
  } finally {
    await c.state.updateOne(
      { _id: "pilot", owner },
      { $unset: { owner: 1, until: 1 } },
    );
  }
}
const lt = (path, n) => ({ $lt: [{ $ifNull: ["$" + path, 0] }, n] });
export const active = (owner, now) => ({
  _id: "pilot",
  owner,
  until: { $gt: now },
  status: "Running",
  end: { $gt: now },
});
export async function reserveSearch(
  c,
  owner,
  key,
  cfg,
  account,
  now = new Date(),
  live,
) {
  const day = dayKey(now),
    month = day.slice(0, 7);
  const d = "days." + day,
    m = "months." + month,
    slot = "reserved." + key;
  check(
    cfg.enabled && account.remaining > 0,
    "Search disabled or provider credits exhausted",
    409,
  );
  // Keep a conservative local balance even if the provider reports stale usage.
  const cycle = hash(account.renewal || "unreported");
  const balance = "balance." + cycle;
  const remaining = {
    $min: [account.remaining, { $ifNull: ["$" + balance, account.remaining] }],
  };
  const s = await c.state.findOneAndUpdate(
    {
      ...(live
        ? liveGuard(owner, now, live)
        : { ...active(owner, now), total: { $lt: cfg.total } }),
      [slot]: { $exists: false },
      $expr: {
        $and: [
          lt(d, cfg.daily),
          lt(m, cfg.monthly),
          live
            ? lt("live.searches", live.plan.queries.length)
            : { $lt: ["$total", "$cap"] },
          { $gt: [remaining, 0] },
        ],
      },
    },
    [
      {
        $set: {
          [d]: { $add: [{ $ifNull: ["$" + d, 0] }, 1] },
          [m]: { $add: [{ $ifNull: ["$" + m, 0] }, 1] },
          ...(live
            ? {
                "live.searches": { $add: ["$live.searches", 1] },
                "live.pending": { key, stage: "search" },
              }
            : { total: { $add: ["$total", 1] } }),
          [slot]: true,
          [balance]: { $subtract: [remaining, 1] },
          estimatedRemaining: { $subtract: [remaining, 1] },
        },
      },
    ],
    { returnDocument: "after" },
  );
  check(s, "Quota reached, duplicate request or inactive pilot", 409);
}
export function liveGuard(owner, now, live) {
  check(live.plan.day === dayKey(now), "Confirmation expired", 409);
  return {
    _id: "pilot",
    owner,
    until: { $gt: now },
    "live.id": live.id,
    "live.revision": live.revision,
    "live.active": true,
    "live.cancelled": false,
    version: live.plan.version,
  };
}
export async function reserveAI(
  c,
  owner,
  settings,
  amount,
  now = new Date(),
  stage = "screening",
  key,
  cfg = config(),
) {
  return reserveQuota(c, owner, settings, amount, now, stage, key, cfg, false);
}

// One isolated, pre-pilot evaluation. No route accepts this scope or a user-supplied cap.
// Only monetary and daily counters are shared. The pilot lifecycle is unchanged.
export async function reserveEvaluation(
  c,
  owner,
  settings,
  now,
  stage,
  key,
  cfg,
) {
  const p = policy(settings, cfg);
  if (
    !["screening", "advanced"].includes(stage) ||
    !enabled(cfg, p, stage) ||
    p.mode !== "hybrid" ||
    !/^[a-f0-9]{64}$/.test(key)
  )
    return null;
  return reserveQuota(
    c,
    owner,
    settings,
    ceiling(cfg, stage),
    now,
    stage,
    key,
    cfg,
    true,
  );
}

export function reserveLiveAI(
  c,
  owner,
  settings,
  amount,
  now,
  stage,
  key,
  cfg,
  live,
) {
  return reserveQuota(
    c,
    owner,
    settings,
    amount,
    now,
    stage,
    key,
    cfg,
    false,
    live,
  );
}
async function reserveQuota(
  c,
  owner,
  settings,
  amount,
  now,
  stage,
  key,
  cfg,
  evaluation,
  live,
) {
  const p = policy(settings, cfg);
  if (
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    !["hybrid", stage].includes(p.mode)
  )
    return null;
  const day = dayKey(now),
    cost = "cost." + day.slice(0, 7);
  // Preserve the pre-upgrade screening counter and shared monthly ledger.
  const n = (stage === "advanced" ? "advancedCalls." : "candidates.") + day;
  const slot =
    key && (evaluation ? "buyerEvalV1.attempts." : "aiAttempts.") + key;
  const counters = live
    ? { "live.spent": amount, ["live." + stage]: 1 }
    : evaluation
      ? { "buyerEvalV1.amount": amount, ["buyerEvalV1." + stage]: 1 }
      : { aiTotal: 1 };
  const guard = live
    ? liveGuard(owner, now, live)
    : evaluation
      ? { _id: "pilot", owner, until: { $gt: now }, status: "Idle" }
      : active(owner, now);
  const scopeLimits = live
    ? [
        lt("live." + stage, live.plan[stage]),
        { $lte: [{ $add: ["$live.spent", amount] }, live.plan.budget] },
      ]
    : evaluation
      ? [
          lt("buyerEvalV1." + stage, stage === "advanced" ? 5 : 20),
          {
            $lte: [
              { $add: [{ $ifNull: ["$buyerEvalV1.amount", 0] }, amount] },
              1e9,
            ],
          },
        ]
      : [lt("aiTotal", "$aiCap")];
  const result = await c.state.updateOne(
    {
      ...guard,
      "settings.aiEnabled": true,
      ...(key ? { [slot]: { $exists: false } } : {}),
      $expr: {
        $and: [
          lt(n, {
            $min: [
              p[stage + "Limit"],
              { $ifNull: ["$settings." + stage + "Limit", p[stage + "Limit"]] },
            ],
          }),
          ...scopeLimits,
          {
            $lte: [
              { $add: [{ $ifNull: ["$" + cost, 0] }, amount] },
              {
                $min: [
                  Math.floor(p.budget * 1e9),
                  { $multiply: ["$settings.budget", 1e9] },
                ],
              },
            ],
          },
        ],
      },
    },
    {
      $inc: { [cost]: amount, [n]: 1, ...counters },
      ...(key
        ? {
            $set: {
              [slot]: true,
              ...(live ? { "live.pending": { key, stage } } : {}),
            },
          }
        : {}),
    },
  );
  return result.modifiedCount ? cost : null;
}
export async function cleanup(c, days) {
  const createdAt = { $lt: new Date(Date.now() - days * DAY) };
  const ids = await c.results.distinct("_id", { createdAt });
  // Keep expired manual checks visible until the normal retention cutoff.
  await c.inventory.deleteMany({ validUntil: createdAt });
  await Promise.all(
    ["jobs", "partners", "ai", "logs", "results", "reviews", "liveRuns"].map(
      (k) =>
        c[k].deleteMany(
          k === "reviews"
            ? { $or: [{ createdAt }, { result: { $in: ids } }] }
            : { createdAt },
        ),
    ),
  );
  await c.state.updateOne(
    { _id: "pilot" },
    { $set: { lastCleanup: dayKey() } },
  );
}
