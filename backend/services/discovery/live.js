import { randomUUID } from "node:crypto";
import {
  account,
  search,
  config,
  check,
  dayKey,
  hash,
  DiscoveryError,
} from "./provider.js";
import {
  current,
  locked,
  log,
  reserveSearch,
  liveGuard,
  limit,
} from "./store.js";
import { refreshAccount } from "./jobs.js";
import { analyze, complete } from "./ai.js";
import { resolveModels, policy, enabled } from "./hybrid.js";
import {
  buildPlan,
  templates,
  liveTemplate,
  liveCeiling,
  domainsFor,
} from "./livePlan.js";
import {
  performance,
  prepare,
  persist,
  queue,
  summary,
  inScope,
} from "./liveResults.js";
import { matches, inventory } from "./matching.js";
import { evaluate } from "./analysis.js";

const templateList = async (c) => {
  const list = await c.liveQueries
    .find()
    .sort({ position: 1, _id: 1 })
    .toArray();
  const overrides = new Map(list.map((t) => [t._id, t]));
  return [
    ...list.filter((t) => t.custom),
    ...templates.map((t) => overrides.get(t._id) || t),
  ];
};
const byRun = (live) =>
  live.plan.target ? { _id: live.plan.target } : { liveId: live.id };
async function status(c, actor) {
  const { live } = await current(c);
  if (!live) return null;
  const [jobs, rows, usage] = await Promise.all([
    c.jobs.find({ liveId: live.id }, { projection: { staged: 0 } }).toArray(),
    c.results.find(byRun(live), { projection: { history: 0 } }).toArray(),
    c.ai.find({ liveId: live.id }).toArray(),
  ]);
  const counts = summary(rows, jobs, usage);
  return {
    ...live,
    owner: actor === live.actor,
    actor: undefined,
    pending: undefined,
    counts,
    remaining: Math.max(0, live.plan.queries.length - live.searches),
  };
}
async function cards(c, s, cfg, run) {
  const filter = run ? { liveId: run } : { liveId: { $exists: true } };
  const [rows, usage, properties] = await Promise.all([
    c.results
      .find(filter, { projection: { history: 0 } })
      .sort({ createdAt: -1 })
      .limit(140)
      .toArray(),
    c.ai
      .find(
        { liveId: { $exists: true } },
        { projection: { result: 1, amount: 1 } },
      )
      .toArray(),
    inventory(c),
  ]);
  const ids = [...new Set(rows.map((o) => o.liveId))];
  const plans = await c.liveRuns
    .find({ _id: { $in: ids } }, { projection: { "plan.filters": 1 } })
    .toArray();
  const filters = new Map(plans.map((r) => [r._id, r.plan.filters]));
  return rows.map((o) => {
    const model = o.advanced || o.screening;
    const assessment = evaluate(o, s.settings.weights);
    const options = matches(o, properties, true);
    const cost = usage
      .filter((a) => a.result === o._id)
      .reduce((n, a) => n + a.amount, 0);
    const outside = !!o.analysis && !inScope(o, filters.get(o.liveId) ?? {});
    return {
      ...o,
      ...assessment,
      outside,
      score: model?.score ?? null,
      cost,
      matchCount: options.length,
      confirmed: options.filter((p) => !p.internalOnly).length,
      canAdvance: !!queue([o], s, cfg, { plan: { target: o._id } }, "advanced")
        .length,
    };
  });
}

async function quote(c, s, cfg, b, actor, providers, preview) {
  const target = b.target ?? null;
  if (target !== null) {
    check(typeof target === "string" && /^[a-f0-9]{64}$/.test(target));
    const item = await c.results.findOne({
      _id: target,
      liveId: { $exists: true },
    });
    check(
      item && queue([item], s, cfg, { plan: { target } }, "advanced").length,
      "Ineligible opportunity",
      409,
    );
  }
  if (!preview && !target) {
    check(cfg.enabled, "Search disabled", 409);
    await limit(c, actor + "account", 6);
    await refreshAccount(c, providers.account);
    s = await current(c);
  }
  const plan = buildPlan(s, cfg, await templateList(c), b.filters, target);
  if (preview) return { plan };
  check(!s.live?.active, "Discovery in progress", 409);
  check(target ? plan.advanced : plan.queries.length, "No capacity", 409);
  const id = randomUUID();
  const expires = new Date(Date.now() + 300000);
  await c.liveRuns.insertOne({
    _id: id,
    actor,
    plan,
    expires,
    createdAt: new Date(),
  });
  return { plan, id, expires };
}

async function start(c, s, cfg, b, actor, owner) {
  check(
    b.confirmed === true && b.permissions === true && b.idempotencyKey === b.id,
    "Confirmation required",
    403,
  );
  const record = await c.liveRuns.findOne({ _id: b.id, actor });
  check(record, "Confirmation expired", 409);
  if (record.startedAt || s.live?.id === b.id) return { id: b.id };
  check(
    !s.live?.active && record.expires > new Date(),
    "Confirmation expired",
    409,
  );
  const { plan } = record;
  const updated = buildPlan(
    s,
    cfg,
    await templateList(c),
    plan.filters,
    plan.target,
  );
  check(
    hash(JSON.stringify(updated)) === hash(JSON.stringify(plan)),
    "Plan changed",
    409,
  );
  const live = {
    id: b.id,
    actor,
    plan,
    createdAt: new Date(),
    stage: "Queued",
    active: true,
    cancelled: false,
    revision: 0,
    searches: 0,
    screening: 0,
    advanced: 0,
    spent: 0,
    errors: [],
    pending: null,
  };
  // Consume the one-time quote first. A crash before activation cannot dispatch anything.
  const claim = await c.liveRuns.updateOne(
    { _id: b.id, actor, startedAt: null, expires: { $gt: new Date() } },
    { $set: { startedAt: live.createdAt }, $unset: { expires: 1 } },
  );
  check(claim.modifiedCount, "Confirmation expired", 409);
  const result = await c.state.updateOne(
    {
      _id: "pilot",
      owner,
      version: plan.version,
      "live.active": { $ne: true },
      until: { $gt: new Date() },
    },
    { $set: { live } },
  );
  check(result.modifiedCount, "Discovery in progress", 409);
  await log(c, actor, "Live discovery confirmed", b.id);
  return { id: b.id };
}

async function advance(c, s, cfg, b, actor, owner, providers) {
  const l = s.live;
  check(
    l?.id === b.id && l.actor === actor,
    "Only the initiating administrator can resume",
    403,
  );
  if (!l.active || b.revision !== l.revision) return;
  const { plan } = l;
  const update = async (stage, error, active = true) => {
    const set = {
      "live.stage": stage,
      "live.active": active,
      "live.pending": null,
    };
    if (!active) set["live.endedAt"] = new Date();
    const result = await c.state.findOneAndUpdate(
      {
        _id: "pilot",
        owner,
        "live.id": l.id,
        "live.revision": l.revision,
        "live.active": true,
      },
      {
        $set: set,
        $inc: { "live.revision": 1 },
        ...(error ? { $push: { "live.errors": error } } : {}),
      },
      { returnDocument: "after" },
    );
    if (!active && result)
      await c.liveRuns.updateOne(
        { _id: l.id },
        { $set: { outcome: result.live } },
      );
  };
  const finish = (stage, error) => update(stage, error, false);
  if (
    plan.day !== dayKey() ||
    s.version !== plan.version ||
    (!plan.target && !cfg.enabled)
  ) {
    await drain(c, l.id);
    return finish("Partially Completed", "Plan changed");
  }
  // Recover an interrupted invocation without resending its reserved provider call.
  if (l.pending) {
    const { key, stage } = l.pending;
    if (stage === "search") {
      const job = await c.jobs.findOne({ _id: key });
      if (job?.staged) return update("Filtering");
      const query = plan.queries[l.searches - 1];
      await c.jobs.updateOne(
        { _id: key },
        {
          $set: { status: "Failed", message: "Interrupted request" },
          $setOnInsert: {
            liveId: l.id,
            createdAt: l.createdAt,
            day: plan.day,
            actor,
            template: query.template,
            phrase: query.params.q,
            language: query.params.hl,
            domains: query.domains,
            page: 0,
            partner: false,
          },
        },
        { upsert: true },
      );
    } else {
      const usage = await c.ai.findOne({ liveId: l.id, attempt: key });
      if (usage?.status === "Complete") return update(l.stage);
      await c.ai.updateOne(
        { liveId: l.id, attempt: key, status: "Reserved" },
        { $set: { status: "Failed" } },
      );
    }
    return update(l.stage, "Interrupted request");
  }
  if (l.stage === "Queued")
    return update(plan.target ? "Advanced Analysis" : "Searching");
  if (l.stage === "Filtering") {
    const job = await c.jobs.findOne({ _id: plan.queries[l.searches - 1].key });
    if (job?.staged) await persist(c, job);
    return update(
      l.searches < plan.queries.length ? "Searching" : "AI Screening",
    );
  }
  if (l.searches < plan.queries.length) {
    const query = plan.queries[l.searches],
      { key, params } = query;
    check(
      query.domains.every((d) =>
        domainsFor(s.settings, query.source).includes(d),
      ),
      "Plan changed",
      409,
    );
    try {
      await reserveSearch(c, owner, key, cfg, s.account, new Date(), l);
    } catch (e) {
      if (!(e instanceof DiscoveryError)) throw e;
      return finish("Budget Exhausted", "No capacity");
    }
    await c.jobs.insertOne({
      _id: key,
      liveId: l.id,
      createdAt: new Date(),
      day: dayKey(),
      actor,
      status: "Reserved",
      template: query.template,
      phrase: params.q,
      language: params.hl,
      domains: query.domains,
      page: 0,
      partner: false,
    });
    if (!(await c.state.findOne(liveGuard(owner, new Date(), l)))) {
      await c.jobs.updateOne({ _id: key }, { $set: { status: "Cancelled" } });
      return;
    }
    let rows;
    try {
      rows = await providers.search(params);
    } catch {
      await c.jobs.updateOne(
        { _id: key },
        { $set: { status: "Failed", message: "Search failed" } },
      );
      return update("Searching", "Search failed");
    }
    const staged = prepare(rows, query, s.settings, l.id, key);
    await c.jobs.updateOne(
      { _id: key },
      {
        $set: {
          staged,
          found: rows.length,
          filtered: rows.length - staged.length,
          status: "Filtering",
        },
      },
    );
    // Cancellation can race with a provider response. Keep the returned public
    // excerpts, but never dispatch another request for this cancelled run.
    await update("Filtering");
    if ((await current(c)).live.cancelled) await drain(c, l.id);
    return;
  }
  const rows = await c.results.find(byRun(l)).toArray();
  const p = policy(s.settings, cfg);
  for (const stage of ["screening", "advanced"]) {
    if (
      stage === "screening" &&
      (plan.target || l.stage === "Advanced Analysis")
    )
      continue;
    const todo = queue(rows, s, cfg, l, stage);
    if (!todo.length) continue;
    if (l[stage] >= plan[stage]) {
      if (!plan[stage] && plan.budget < liveCeiling(cfg, stage))
        return finish("Budget Exhausted");
      if (!plan[stage])
        return finish(
          "Partially Completed",
          !enabled(cfg, p, stage) ||
            p.mode !== "hybrid" ||
            cfg.mode !== "hybrid"
            ? "AI disabled"
            : "No capacity",
        );
      continue;
    }
    const reservation = liveCeiling(cfg, stage);
    if (
      !reservation ||
      !enabled(cfg, p, stage) ||
      cfg.mode !== "hybrid" ||
      p.mode !== "hybrid"
    )
      return finish("Partially Completed", "AI disabled");
    if (
      l.spent + reservation > plan.budget ||
      (s.cost?.[plan.day.slice(0, 7)] || 0) + reservation >
        Math.floor(p.budget * 1e9)
    )
      return finish("Budget Exhausted");
    const label = stage === "screening" ? "AI Screening" : "Advanced Analysis";
    if (l.stage !== label) return update(label);
    try {
      const ok = await analyze(
        c,
        owner,
        todo[0],
        s.settings,
        cfg,
        providers.complete,
        stage,
        { ...l, reservation },
      );
      if (!ok) {
        const state = await current(c);
        if (!state.live.pending)
          return finish("Partially Completed", "AI unavailable");
        return update(label, "Analysis failed");
      }
      return update(label);
    } catch (e) {
      if (!(e instanceof DiscoveryError)) throw e;
      return finish("Partially Completed", "Analysis failed");
    }
  }
  if (
    !plan.target &&
    ["screening", "advanced"].some(
      (stage) =>
        l[stage] >= plan[stage] && queue(rows, s, cfg, l, stage).length,
    )
  )
    return finish("Partially Completed", "No capacity");
  const success =
    rows.length ||
    (await c.jobs.countDocuments({ liveId: l.id, status: "Complete" }));
  return finish(
    l.errors.length
      ? success && !plan.target
        ? "Partially Completed"
        : "Failed"
      : "Completed",
  );
}

async function drain(c, id) {
  const job = await c.jobs.findOne({
    liveId: id,
    status: "Filtering",
    staged: { $exists: true },
  });
  if (job) await persist(c, job);
}

export function createLiveHandler(providers = { account, search, complete }) {
  return async (req, res) => {
    const c = req.c,
      actor = req.adminUser.id,
      b = req.body,
      action = req.params.action;
    check(b && typeof b === "object" && !Array.isArray(b));
    const s = await current(c),
      cfg = resolveModels(config(), s.settings);
    if (["step", "start", "stop"].includes(action))
      check(typeof b.id === "string" && /^[0-9a-f-]{36}$/.test(b.id));
    switch (action) {
      case "status":
        return res.json({ live: await status(c, actor) });
      case "dashboard": {
        check(
          !b.run ||
            (typeof b.run === "string" && /^[0-9a-f-]{36}$/.test(b.run)),
        );
        const [live, queries, stats, items, runs] = await Promise.all([
          status(c, actor),
          templateList(c),
          performance(c),
          cards(c, s, cfg, b.run),
          c.liveRuns
            .find(
              { startedAt: { $exists: true }, "plan.target": null },
              { projection: { startedAt: 1, "plan.filters": 1 } },
            )
            .sort({ createdAt: -1 })
            .toArray(),
        ]);
        return res.json({ live, queries, stats, items, runs });
      }
      case "preview":
        return res.json(await quote(c, s, cfg, b, actor, providers, true));
      case "stop": {
        const stopped = await c.state.findOneAndUpdate(
          { _id: "pilot", "live.id": b.id, "live.active": true },
          {
            $set: {
              "live.active": false,
              "live.cancelled": true,
              "live.stage": "Cancelled",
              "live.endedAt": new Date(),
            },
            $inc: { "live.revision": 1 },
          },
          { returnDocument: "after" },
        );
        if (stopped) {
          await drain(c, b.id);
          await c.liveRuns.updateOne(
            { _id: b.id },
            { $set: { outcome: stopped.live } },
          );
          await log(c, actor, "Live discovery cancelled", b.id);
        }
        return res.json({ live: await status(c, actor) });
      }
    }
    const result = await locked(c, async (owner) => {
      const state = await current(c),
        settings = resolveModels(config(), state.settings);
      switch (action) {
        case "quote":
          return quote(c, state, settings, b, actor, providers, false);
        case "start":
          return start(c, state, settings, b, actor, owner);
        case "step":
          await advance(c, state, settings, b, actor, owner, providers);
          const after = await current(c);
          if (after.live?.cancelled)
            await c.liveRuns.updateOne(
              { _id: b.id },
              { $set: { outcome: after.live } },
            );
          return { live: await status(c, actor) };
        case "template": {
          check(!state.live?.active, "Discovery in progress", 409);
          if (b.id) {
            check(typeof b.id === "string" && typeof b.enabled === "boolean");
            const t = (await templateList(c)).find((t) => t._id === b.id);
            check(t);
            await c.liveQueries.replaceOne(
              { _id: t._id },
              { ...t, enabled: b.enabled },
              { upsert: true },
            );
          } else {
            const t = liveTemplate(b);
            await c.liveQueries.updateOne(
              { _id: t._id },
              { $setOnInsert: t },
              { upsert: true },
            );
          }
          await log(c, actor, "Live template updated");
          return { ok: true };
        }
        default:
          check(false, "Unknown action", 404);
      }
    });
    res.json(result);
  };
}
