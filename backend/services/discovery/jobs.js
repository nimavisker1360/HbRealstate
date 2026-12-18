import {
  account,
  search,
  dayKey,
  DAY,
  hash,
  check,
  DiscoveryError,
} from "./provider.js";
import { current, active, reserveSearch, statusOf, log } from "./store.js";
import {
  analyze,
  priced,
  allowedSource,
  checkModel,
  attemptKey,
} from "./ai.js";
import {
  policy,
  priority,
  nextStage,
  enabled,
  modelFor,
  resolveModels,
  ceiling,
} from "./hybrid.js";
import { candidate, similar, sanitize, safeUrl } from "./analysis.js";
import { dailyPlan, paramsFor } from "./templates.js";

function business(row, q) {
  const name = sanitize(row.title, 120),
    address = sanitize(row.address, 240);
  if (!name) return;
  const place =
    typeof row.place_id === "string" && /^[\w-]{5,180}$/.test(row.place_id)
      ? row.place_id
      : null;
  const params = new URLSearchParams({ api: "1", query: name + " " + address });
  if (place) params.set("query_place_id", place);
  return {
    _id: hash(place || name + address + q.country),
    name,
    address,
    country: q.country,
    category: sanitize(row.type, 90),
    website: safeUrl(row.website),
    phone:
      typeof row.phone === "string" && /^[+()0-9 .-]{5,30}$/.test(row.phone)
        ? row.phone
        : null,
    maps: "https://www.google.com/maps/search/?" + params,
    rating: Number.isFinite(row.rating) ? row.rating : null,
    reviews: Number.isInteger(row.reviews) ? row.reviews : null,
  };
}
export async function storeResults(c, q, settings, rows, key) {
  const table = q.partner ? c.partners : c.results;
  const existing = q.partner
    ? []
    : await table
        .find({}, { projection: { fingerprint: 1, title: 1, description: 1 } })
        .toArray();
  const ids = [],
    items = [];
  for (const row of rows) {
    const o = q.partner ? business(row, q) : candidate(row, q, settings);
    if (!o) continue;
    ids.push(o._id);
    if (items.some((x) => x._id === o._id)) continue;
    if (!q.partner) {
      o.possibleDuplicate =
        existing.find((x) => x._id !== o._id && similar(x, o))?._id || null;
      if (o.possibleDuplicate && o.block === "REAL_ESTATE_AGENT")
        o.repeatedMarketing = true;
      existing.push(o);
    }
    items.push({ ...o, createdAt: new Date(), firstJob: key });
  }
  let added = 0;
  if (items.length) {
    const result = await table.bulkWrite(
      items.map((o) => ({
        updateOne: {
          filter: { _id: o._id },
          update: { $setOnInsert: o },
          upsert: true,
        },
      })),
    );
    added = result.upsertedCount;
  }
  return {
    ids: [...new Set(ids)],
    added,
    found: ids.length,
    duplicates: ids.length - added,
    filtered: rows.length - ids.length,
  };
}
export const jobKey = (params) =>
  hash(dayKey() + JSON.stringify(params).toLowerCase().replace(/\s+/g, " "));
export async function refreshAccount(c, provider = account) {
  const snapshot = await provider();
  await c.state.updateOne(
    { _id: "pilot" },
    { $set: { account: snapshot, estimatedRemaining: snapshot.remaining } },
  );
  return snapshot;
}
export async function runSearch(
  c,
  owner,
  q,
  page,
  cfg,
  actor,
  providers = { account, search },
) {
  const s = await current(c);
  check(
    statusOf(s) === "Running" && cfg.enabled,
    "Start or resume the pilot first",
    409,
  );
  const params = paramsFor(q, s.settings, page),
    key = jobKey(params);
  check(!s.reserved?.[key], "Already requested today", 409);
  const snapshot = await refreshAccount(c, providers.account);
  await reserveSearch(c, owner, key, cfg, snapshot);
  const job = {
    _id: key,
    createdAt: new Date(),
    day: dayKey(),
    actor,
    status: "Reserved",
    query: q._id || null,
    phrase: params.q,
    language: params.hl,
    page,
    partner: !!q.partner,
  };
  await c.jobs.insertOne(job);
  try {
    const gate = await c.state.findOne(active(owner, new Date()));
    check(gate, "Pilot halted", 409);
    const rows = await providers.search(params);
    const counts = await storeResults(c, q, s.settings, rows, key);
    await c.jobs.updateOne(
      { _id: key },
      { $set: { ...counts, status: "Complete" } },
    );
    return counts;
  } catch (e) {
    const message =
      e instanceof DiscoveryError ? e.message : "Processing interrupted";
    await c.jobs.updateOne(
      { _id: key },
      { $set: { status: "Failed", message } },
    );
    await log(c, actor, message, key);
    throw e;
  }
}
export async function batch(
  c,
  owner,
  cfg,
  actor,
  deadline,
  includeSearch = true,
) {
  const s = await current(c);
  cfg = resolveModels(cfg, s.settings);
  check(statusOf(s) === "Running", "Pilot inactive", 409);
  let searches = 0,
    classified = 0,
    warning;
  if (includeSearch) {
    const queries = await c.queries
      .find()
      .sort({ position: 1, _id: 1 })
      .toArray();
    const index = Math.round(
      (Date.parse(dayKey()) - Date.parse(dayKey(s.start))) / DAY,
    );
    for (const q of dailyPlan(queries, s.settings, index)) {
      if (Date.now() + 17000 > deadline) break;
      const state = await current(c);
      if (state.reserved?.[jobKey(paramsFor(q, state.settings))]) continue;
      if (
        (state.days?.[dayKey()] || 0) >= cfg.daily ||
        state.total >= state.cap
      )
        break;
      try {
        await runSearch(c, owner, q, 0, cfg, actor);
        searches++;
      } catch (e) {
        if (!(e instanceof DiscoveryError)) throw e;
        warning = e.message;
        await log(c, actor, warning);
        break;
      }
    }
  }
  if (priced(s.settings, cfg)) {
    const p = policy(s.settings, cfg);
    const paused = new Set();
    // Drain previously ranked requests first, then rank newly screened posts together.
    for (const stage of ["advanced", "screening", "advanced"]) {
      if (paused.has(stage) || !enabled(cfg, p, stage)) continue;
      const model = modelFor(cfg, stage);
      const state = await current(c);
      const day = dayKey();
      const used =
        (stage === "advanced" ? state.advancedCalls : state.candidates)?.[
          day
        ] || 0;
      const limit = p[stage + "Limit"] - used;
      if (
        limit <= 0 ||
        (state.cost?.[day.slice(0, 7)] || 0) + ceiling(cfg, stage) >
          p.budget * 1e9
      )
        continue;
      const rows = (
        await c.results
          .find({
            status: "Pending",
            liveId: null,
            block: null,
            possibleDuplicate: null,
            crmId: null,
          })
          .toArray()
      )
        .filter(
          (o) =>
            nextStage(o, p) === stage &&
            !state.aiAttempts?.[attemptKey(o, stage, model)] &&
            allowedSource(o, s.settings),
        )
        .sort((a, b) => priority(b) - priority(a) || a.createdAt - b.createdAt)
        .slice(0, limit);
      if (!rows.length || Date.now() + 5500 > deadline) continue;
      if (!(await checkModel(c, cfg, stage)).available) {
        paused.add(stage);
        warning = "Model unavailable. Requests remain queued.";
        continue;
      }
      for (const o of rows) {
        if (Date.now() + (stage === "advanced" ? 22000 : 13000) > deadline)
          break;
        if (!(await analyze(c, owner, o, s.settings, cfg, undefined, stage))) {
          warning =
            "AI processing paused. Check model status, budget and usage.";
          paused.add(stage);
          break;
        }
        classified++;
      }
    }
  }
  return { searches, classified, warning };
}
