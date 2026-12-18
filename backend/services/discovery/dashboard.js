import { dayKey, DAY, config } from "./provider.js";
import { evaluate } from "./analysis.js";
import { current, statusOf, cappedAllocation } from "./store.js";
import { inventory, matches } from "./matching.js";
import { regions, markets, sectors } from "./templates.js";
import { priced, allowedSource, attemptKey } from "./ai.js";
import {
  policy,
  nextStage,
  priority,
  stages,
  rates,
  ceiling,
  modelFor,
  resolveModels,
  enabled,
  eligible,
} from "./hybrid.js";

function modelUsage(s, cfg, settings, ai, day, remaining) {
  return stages.map((stage) => {
    const model = modelFor(cfg, stage);
    const recent = ai.filter(
      (r) =>
        r.model === model && dayKey(r.createdAt).startsWith(day.slice(0, 7)),
    );
    const quotaUsed =
      (stage === "advanced" ? s.advancedCalls : s.candidates)?.[day] || 0;
    const limit = settings[stage + "Limit"];
    const maximum = ceiling(cfg, stage) / 1e9;
    const totals = Object.fromEntries(
      ["amount", "input", "output", "reasoning", "cached", "write"].map(
        (key) => [key, recent.reduce((sum, r) => sum + (r[key] || 0), 0)],
      ),
    );
    const status = s.models?.[stage];
    const last = s.lastSuccess?.[stage];
    return {
      stage,
      model,
      limit,
      quotaUsed,
      used: recent.filter((r) => dayKey(r.createdAt) === day).length,
      maximum,
      enabled: enabled(cfg, settings, stage),
      pricing: maximum ? rates[model] : null,
      totals,
      status: status?.model === model ? status : null,
      lastSuccess: last?.model === model ? last.at : null,
      remaining: maximum
        ? Math.max(
            0,
            Math.min(limit - quotaUsed, Math.floor(remaining / maximum)),
          )
        : 0,
    };
  });
}

export async function dashboard(c) {
  const [
    s,
    queries,
    jobs,
    results,
    reviews,
    properties,
    partners,
    ai,
    logs,
    consultants,
  ] = await Promise.all([
    current(c),
    c.queries.find().sort({ position: 1, _id: 1 }).toArray(),
    ...["jobs", "results", "reviews"].map((k) =>
      // Live records have their own run selector. Keep the legacy Vercel response bounded.
      c[k]
        .find(k === "reviews" ? {} : { liveId: null })
        .sort({ createdAt: -1 })
        .toArray(),
    ),
    inventory(c),
    ...["partners", "ai", "logs"].map((k) =>
      c[k].find().sort({ createdAt: -1 }).toArray(),
    ),
    c.db
      .collection("Consultant")
      .find({ available: true }, { projection: { name: 1 } })
      .toArray(),
  ]);
  const cfg = resolveModels(config(), s.settings),
    day = dayKey(),
    month = day.slice(0, 7),
    status = statusOf(s);
  const daysLeft = s.end
    ? Math.max(0, Math.ceil((s.end - Date.now()) / DAY))
    : null;
  const settings = {
    ...s.settings,
    allocation: cappedAllocation(cfg, s.settings.allocation),
    ...policy(s.settings, cfg),
  };
  const monthlyCost = (s.cost?.[month] || 0) / 1e9;
  const remaining = Math.max(0, settings.budget - monthlyCost);
  const models = modelUsage(s, cfg, settings, ai, day, remaining);
  const data = results.map((o) => {
    const assessment = evaluate(o, settings.weights);
    const stage = nextStage(o, settings);
    const permitted = eligible(o) && allowedSource(o, settings);
    const tried = (k) => !!s.aiAttempts?.[attemptKey(o, k, modelFor(cfg, k))];
    const queued =
      !o.liveId && stage && permitted && !tried(stage) ? stage : null;
    // Keep uncertain cases visible to people even when advanced analysis is
    // disabled, exhausted, unavailable or failed. Preserve future retry eligibility.
    const manualReview =
      o.status === "Pending" &&
      !o.crmId &&
      !o.possibleDuplicate &&
      ["UNCERTAIN", "INSUFFICIENT_INFORMATION"].includes(
        assessment.classification,
      );
    // Load verbose model outputs and history only when an administrator opens a record.
    const { history, advanced, screening, ...summary } = o;
    return {
      ...summary,
      ...assessment,
      screening: screening
        ? { score: screening.score, classification: screening.classification }
        : null,
      manualReview,
      workflow:
        o.workflow ||
        (manualReview && "Manual review") ||
        (o.crmId
          ? "Converted to CRM"
          : o.status === "Verified"
            ? "Verified buyer"
            : o.status === "Pending"
              ? "Pending review"
              : o.status),
      detectedLanguage:
        o.advanced?.language || o.screening?.language || o.language,
      analysisCost:
        ai
          .filter((r) => r.result === o._id)
          .reduce((sum, r) => sum + r.amount, 0) / 1e9,
      queue: queued,
      canAdvance: !o.liveId && permitted && !tried("advanced"),
      ranking: priority(o),
      matchCount: matches(o, properties).length,
    };
  });
  const verified = data.filter(
    (o) => o.qualified && o.status === "Verified",
  ).length;
  const aiCost =
    ai.filter((r) => !r.evaluation).reduce((n, r) => n + r.amount, 0) / 1e9;
  const counts = (kind) =>
    data.filter(
      (o) =>
        o.classification === kind &&
        !["Rejected", "Duplicate"].includes(o.status),
    ).length;
  const unique = data.filter(
    (o) => o.status !== "Duplicate" && o.classification !== "DUPLICATE",
  ).length;
  const metrics = {
    pendingAdvanced: data.filter((o) => o.queue === "advanced").length,
    rejectedAds: data.filter((o) =>
      ["PROPERTY_SELLER", "SPAM", "REAL_ESTATE_AGENT"].includes(
        o.classification,
      ),
    ).length,
    searches: s.total,
    today: s.days?.[day] || 0,
    remaining: s.estimatedRemaining ?? null,
    discovered: jobs
      .filter((j) => !j.partner)
      .reduce((n, j) => n + (j.found || 0), 0),
    unique,
    directBuyers: counts("DIRECT_BUYER"),
    investors: counts("INVESTOR"),
    agentRequests: counts("AGENT_REQUEST"),
    duplicates:
      jobs
        .filter((j) => !j.partner)
        .reduce((n, j) => n + (j.duplicates || 0), 0) +
      data.length -
      unique,
    rejected: data.filter((o) => o.status === "Rejected" || o.excluded).length,
    ownerOnly: counts("OWNER_ONLY"),
    unrelated: counts("UNRELATED"),
    verified,
    aiCost,
    daysLeft,
  };
  const usage = {
    monthly: s.months?.[month] || 0,
    monthlyCost,
    remaining,
    models,
    warnings: [50, 75, 90, 100].filter(
      (level) => monthlyCost * 100 >= settings.budget * level,
    ),
    reported:
      ai
        .filter(
          (r) =>
            dayKey(r.createdAt).startsWith(month) &&
            (r.reported || (r.reported == null && r.input != null)),
        )
        .reduce((n, r) => n + r.amount, 0) / 1e9,
    candidates: s.candidates?.[day] || 0,
    perOpportunity: unique ? aiCost / unique : null,
    perVerified: verified ? aiCost / verified : null,
  };
  return {
    settings,
    version: s.version,
    queries,
    jobs,
    results: data,
    reviews,
    properties,
    partners,
    ai,
    logs,
    consultants,
    metrics,
    usage,
    account: s.account,
    cfg: {
      ...cfg,
      aiReady: priced(settings, cfg),
      maxDaily: models
        .filter((m) => m.enabled)
        .reduce((n, m) => n + m.maximum * m.limit, 0),
    },
    pilot: { status, start: s.start, end: s.end, cap: s.cap },
    regions,
    markets: Object.keys(markets),
    sectors,
  };
}
