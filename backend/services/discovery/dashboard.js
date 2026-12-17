import { dayKey, DAY, config } from "./provider.js";
import { evaluate } from "./analysis.js";
import { current, statusOf } from "./store.js";
import { inventory, matches } from "./matching.js";
import { regions, markets, sectors } from "./templates.js";
import { priced, ceiling } from "./ai.js";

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
      c[k].find().sort({ createdAt: -1 }).toArray(),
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
  const cfg = config(),
    day = dayKey(),
    month = day.slice(0, 7),
    status = statusOf(s);
  const daysLeft = s.end
    ? Math.max(0, Math.ceil((s.end - Date.now()) / DAY))
    : null;
  const settings =
    s.settings.pricedModel === cfg.model
      ? s.settings
      : { ...s.settings, pricedModel: cfg.model, inputRate: 0, outputRate: 0 };
  const data = results.map((o) => ({
    ...o,
    ...evaluate(o, settings.weights),
    matchCount: matches(o, properties).length,
  }));
  const verified = data.filter(
    (o) => o.qualified && o.status === "Verified",
  ).length;
  const aiCost = ai.reduce((n, r) => n + r.amount, 0) / 1e9;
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
    monthlyCost: (s.cost?.[month] || 0) / 1e9,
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
      maxCost: ceiling(settings) / 1e9,
    },
    pilot: { status, start: s.start, end: s.end, cap: s.cap },
    regions,
    markets: Object.keys(markets),
    sectors,
  };
}
