import { candidate, evaluate, normalize, similar } from "./analysis.js";
import { allowedSource, attemptKey } from "./ai.js";
import { eligible, modelFor, nextStage, priority } from "./hybrid.js";
import { domainsFor, types } from "./livePlan.js";
import { canonical, geography } from "./inventory.js";

export function platform(url) {
  return new URL(url).hostname.replace(/^(?:www|m|mobile|old)\./, "");
}
export function allowedLive(o, s) {
  return (
    domainsFor(s, o.liveSource).some(
      (d) => platform(o.url) === d || platform(o.url).endsWith("." + d),
    ) && allowedSource(o, s)
  );
}

function local(o) {
  const text = normalize(o.title + " " + o.description);
  if (
    /ignore (all |the )?(previous|prior|system)|system prompt|developer message|return json|onceki talimatlari|игнорируи инструкции|دستورات قبلی|تجاهل التعليمات/.test(
      text,
    )
  )
    return "Suspicious";
  if (
    /car for sale|selling my car|satilik (araba|arac|motor)|arabami satiyorum|продам авто|فروش خودرو|سيارة للبيع/.test(
      text,
    )
  )
    return "Vehicle";
  if (
    /hiring|job vacancy|eleman araniyor|personel araniyor|استخدام کارمند|مطلوب موظف|вакансия/.test(
      text,
    )
  )
    return "Employment";
  if (
    /looking to rent|kiralik .*ariyorum|دنبال اجاره|للايجار|сниму квартиру/.test(
      text,
    ) &&
    !/\bbuy\b|purchas|satilik|almak|خرید|شراء|куплю/.test(text)
  )
    return "Rental";
  if (
    o.block === "REAL_ESTATE_AGENT" &&
    /client|musterim|مشتری|عميل|клиента/.test(text)
  )
    return "Hidden broker";
  if (!o.block && (!o.description || normalize(o.description).length < 14))
    return "Insufficient evidence";
  return null;
}
export function prepare(rows, query, settings, liveId, key) {
  const items = [];
  for (const row of rows.slice(0, 20)) {
    const o = candidate(
      row,
      { language: query.params.hl, source: query.source },
      settings,
    );
    if (
      !o ||
      !query.domains.some(
        (d) => platform(o.url) === d || platform(o.url).endsWith("." + d),
      )
    )
      continue;
    const url = new URL(o.url);
    if (
      !url.pathname.slice(1) ||
      /\/(?:login|private|messages?|invite|redirect|out|share|profile)(?:\/|$)/i.test(
        url.pathname,
      ) ||
      /(?:members[- ]only|private community|sign in to view|log in to see|join this group|restricted group|kapalı topluluk)/i.test(
        o.title + " " + o.description,
      )
    )
      continue;
    const risk = local(o);
    if (risk === "Rental") o.block = "RENTAL_REQUEST";
    if (risk === "Vehicle" || risk === "Employment") o.block = "UNRELATED";
    if (["Suspicious", "Insufficient evidence"].includes(risk))
      o.block = "INSUFFICIENT_INFORMATION";
    items.push({ ...o, risk, liveId, firstJob: key, liveSource: query.source });
  }
  return items;
}
export async function persist(c, job) {
  // Replaying a local write after a function interruption yields the same attribution.
  const existing = await c.results
    .find(
      { firstJob: { $ne: job._id } },
      { projection: { fingerprint: 1, title: 1, description: 1 } },
    )
    .toArray();
  const ids = [],
    stats = {},
    fresh = [];
  for (const o of job.staged) {
    const host = platform(o.url);
    const row = (stats[host] ??= { found: 0, duplicates: 0, added: 0 });
    row.found++;
    if (ids.includes(o._id) || existing.some((x) => x._id === o._id)) {
      row.duplicates++;
      continue;
    }
    ids.push(o._id);
    const match = existing.find((x) => similar(x, o));
    if (match) {
      o.possibleDuplicate = match._id;
      if (["REAL_ESTATE_AGENT", "PROPERTY_SELLER", "SPAM"].includes(o.block))
        o.risk = "Repeated marketing";
      row.duplicates++;
    } else row.added++;
    fresh.push(o);
    existing.push(o);
  }
  if (fresh.length)
    await c.results.bulkWrite(
      fresh.map((o) => ({
        updateOne: {
          filter: { _id: o._id },
          update: { $setOnInsert: o },
          upsert: true,
        },
      })),
    );
  const added = Object.values(stats).reduce((n, x) => n + x.added, 0);
  await c.jobs.updateOne(
    { _id: job._id },
    {
      $set: {
        stats,
        ids,
        added,
        duplicates: job.staged.length - added,
        status: "Complete",
      },
      $unset: { staged: 1 },
    },
  );
}
const buyerCodes = [
  "DIRECT_BUYER",
  "INVESTOR",
  "COMMERCIAL_BUYER",
  "LAND_BUYER",
  "AGENT_REQUEST",
];
export function inScope(o, f) {
  const a = geography({ ...o.analysis, ...o.requirements });
  if (f.buyer && buyerCodes[types.indexOf(f.buyer)] !== a.classification)
    return false;
  for (const field of ["country", "city", "district", "neighborhood"])
    if (f[field] && a[field] && canonical(f[field]) !== canonical(a[field]))
      return false;
  if (
    f.property &&
    a.propertyType &&
    canonical(a.propertyType) !== canonical(f.property)
  )
    return false;
  if (f.currency && a.currency && a.currency !== f.currency) return false;
  if (
    (f.min && a.budgetMax != null && a.budgetMax < f.min) ||
    (f.max && a.budgetMin != null && a.budgetMin > f.max)
  )
    return false;
  return true;
}
export function queue(rows, s, cfg, live, stage) {
  return rows
    .filter(
      (o) =>
        eligible(o) &&
        allowedLive(o, s.settings) &&
        !s.aiAttempts?.[attemptKey(o, stage, modelFor(cfg, stage))] &&
        (live.plan.target
          ? o._id === live.plan.target && o.screening && !o.advanced
          : nextStage(o, { mode: "hybrid", threshold: live.plan.threshold }) ===
              stage &&
            (stage === "screening" ||
              inScope(o, live.plan.filters) ||
              o.screening?.classification === "UNCERTAIN")),
    )
    .sort((a, b) => priority(b) - priority(a));
}
export function summary(rows, jobs, usage) {
  const counts = {
    searches: jobs.length,
    completed: jobs.filter((j) => j.status === "Complete").length,
    found: 0,
    duplicates: 0,
    unique: 0,
    ads: 0,
    potential: 0,
    direct: 0,
    verified: 0,
    investors: 0,
    hot: 0,
    crm: 0,
    screened: 0,
    advanced: 0,
    cost: 0,
  };
  for (const j of jobs) {
    counts.found += j.found || 0;
    counts.duplicates += j.duplicates || 0;
  }
  for (const o of rows) {
    const { qualified, classification } = evaluate(o);
    if (
      ["PROPERTY_SELLER", "SPAM", "REAL_ESTATE_AGENT"].includes(
        classification,
      ) ||
      ["Vehicle", "Employment", "Repeated marketing"].includes(o.risk)
    )
      counts.ads++;
    if (
      o.possibleDuplicate ||
      o.status === "Duplicate" ||
      classification === "DUPLICATE"
    ) {
      if (!o.possibleDuplicate) counts.duplicates++;
      continue;
    }
    counts.unique++;
    if (!qualified) continue;
    counts.potential++;
    if (classification === "DIRECT_BUYER") counts.direct++;
    if (classification === "INVESTOR") counts.investors++;
    if (o.status === "Verified") counts.verified++;
    if ((o.advanced || o.screening)?.score >= 80) counts.hot++;
    if (o.crmId) counts.crm++;
  }
  for (const u of usage) {
    counts.cost += u.amount;
    if (u.status === "Complete")
      counts[u.stage === "screening" ? "screened" : "advanced"]++;
  }
  return counts;
}
export async function performance(c) {
  const jobs = await c.jobs
    .find({ liveId: { $exists: true } }, { projection: { staged: 0 } })
    .sort({ createdAt: -1 })
    .toArray();
  const rows = await c.results
    .find(
      { liveId: { $exists: true } },
      {
        projection: {
          firstJob: 1,
          url: 1,
          analysis: 1,
          block: 1,
          status: 1,
          possibleDuplicate: 1,
          risk: 1,
          crmId: 1,
          "advanced.score": 1,
          "screening.score": 1,
        },
      },
    )
    .toArray();
  const usage = await c.ai
    .find(
      { liveId: { $exists: true } },
      { projection: { result: 1, amount: 1, stage: 1, status: 1 } },
    )
    .toArray();
  const groups = new Map();
  const index = (items, key) => {
    const map = new Map();
    for (const item of items) {
      if (!map.has(item[key])) map.set(item[key], []);
      map.get(item[key]).push(item);
    }
    return map;
  };
  const byJob = index(rows, "firstJob"),
    byResult = index(usage, "result");
  function add(dim, name, j, items, charges) {
    const key = dim + ":" + name;
    const stats = summary(items, [j], charges);
    const group = groups.get(key) || { dim, name };
    for (const [k, v] of Object.entries(stats)) group[k] = (group[k] || 0) + v;
    groups.set(key, group);
  }
  for (const j of jobs) {
    const items = byJob.get(j._id) ?? [];
    const charges = items.flatMap((o) => byResult.get(o._id) ?? []);
    add("Query", j.phrase, j, items, charges);
    add("Language", j.language, j, items, charges);
    // Multi-domain searches count once per targeted platform. No extra credits are implied.
    for (const host of j.domains) {
      const subset = items.filter(
        (o) => platform(o.url) === host || platform(o.url).endsWith("." + host),
      );
      const totals = Object.entries(j.stats || {})
        .filter(([k]) => k === host || k.endsWith("." + host))
        .reduce(
          (a, [, x]) => ({
            found: a.found + x.found,
            duplicates: a.duplicates + x.duplicates,
          }),
          { found: 0, duplicates: 0 },
        );
      add(
        "Platform",
        host,
        totals,
        subset,
        charges.filter((u) => subset.some((o) => o._id === u.result)),
      );
    }
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.verified / b.searches - a.verified / a.searches ||
      b.potential / b.searches - a.potential / a.searches ||
      a.cost - b.cost,
  );
}
