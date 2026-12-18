import { inventory, matches, optionKey } from "./matching.js";
import {
  active,
  current,
  reserveAI,
  liveGuard,
  reserveLiveAI,
  log,
} from "./store.js";
import { check, hash } from "./provider.js";
import { candidate, filter } from "./analysis.js";
import { payloadFor, parseOutput } from "./classification.js";
import {
  ceiling,
  rates,
  resolveModels,
  policy,
  enabled,
  eligible,
  modelFor,
  stages,
  usageFor,
} from "./hybrid.js";

// Discovery only. Fixed official endpoints, no redirects, tools, automatic retries or chatbot changes.
async function request(path, payload, timeout) {
  const response = await fetch("https://api.openai.com/v1/" + path, {
    method: payload ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + process.env.OPENAI_API_KEY,
      "Content-Type": "application/json",
    },
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  if (!response.ok)
    throw Object.assign(new Error("Model request failed"), {
      http: response.status,
    });
  return response.json();
}
export async function probe(model) {
  const info = { model, checkedAt: new Date(), available: false };
  if (!process.env.OPENAI_API_KEY || !/^[a-z0-9._-]{1,100}$/i.test(model))
    return info;
  try {
    const data = await request(
      "models/" + encodeURIComponent(model),
      null,
      4000,
    );
    return {
      ...info,
      available: data.id === model,
      shutdown:
        typeof data.shutdown_date === "string" ? data.shutdown_date : null,
    };
  } catch (e) {
    return { ...info, http: e.http || null };
  }
}
export async function checkModel(c, cfg, stage, force = false) {
  const model = modelFor(cfg, stage);
  const previous = (await current(c)).models?.[stage];
  if (
    !force &&
    previous?.model === model &&
    Date.now() - previous.checkedAt < 300000
  )
    return previous;
  const result = await probe(model);
  await c.state.updateOne(
    { _id: "pilot" },
    { $set: { ["models." + stage]: result } },
  );
  return result;
}

export const priced = (s, cfg) =>
  stages.some((k) => enabled(cfg, policy(s, cfg), k));
export function allowedSource(o, s) {
  if (filter(o.title + " " + o.description)) return false;
  const source =
    {
      Facebook: "Facebook",
      Reddit: "Reddit",
      "expat.com": "Expat",
      "expatforum.com": "Forum",
    }[o.source] || "Public";
  return !!candidate(
    { link: o.url, title: o.title, snippet: o.description },
    { source, language: o.language },
    s,
  );
}
export function attemptKey(o, stage, model) {
  const requirements =
    stage === "advanced"
      ? Object.entries(o.requirements || {}).sort(([a], [b]) =>
          a.localeCompare(b),
        )
      : [];
  return hash(JSON.stringify([model, stage, o.fingerprint, requirements]));
}
export async function complete(payload, timeout) {
  return request(
    "responses",
    payload,
    timeout ?? (payload.reasoning.effort === "none" ? 10500 : 20000),
  );
}
export function verifyResponseModel(res, model) {
  const id = res?.model;
  check(
    id === model ||
      (typeof id === "string" &&
        id.startsWith(model + "-") &&
        /^\d{4}-\d\d-\d\d$/.test(id.slice(model.length + 1))),
    "Unexpected response model",
  );
}
export function responseText(res) {
  check(
    res.status === "completed" && Array.isArray(res.output),
    "Incomplete response",
  );
  const content = res.output
    .filter((x) => x.type === "message")
    .flatMap((m) => m.content);
  check(
    content.length === 1 &&
      content[0]?.type === "output_text" &&
      typeof content[0].text === "string",
    "Missing or refused classification",
  );
  return content[0].text;
}

export async function analyze(
  c,
  owner,
  o,
  s,
  cfg,
  send = complete,
  stage = "screening",
  live,
) {
  cfg = resolveModels(cfg, s);
  const p = policy(s, cfg),
    model = modelFor(cfg, stage);
  if (
    !!o.liveId !== !!live ||
    !enabled(cfg, p, stage) ||
    !eligible(o) ||
    !allowedSource(o, s) ||
    (stage === "screening" && (o.screening || o.advanced || o.analysis))
  )
    return false;
  const key = attemptKey(o, stage, model);
  const query = {
    _id: o._id,
    crmId: null,
    status: { $nin: ["Rejected", "Duplicate"] },
  };
  if (!(await c.results.findOne(query, { projection: { _id: 1 } })))
    return false;
  if (send === complete && !(await checkModel(c, cfg, stage)).available) {
    if (stage === "advanced")
      await c.results.updateOne(query, { $set: { pendingAdvanced: true } });
    return false;
  }
  const options =
    stage === "advanced" && o.analysis ? matches(o, await inventory(c)) : [];
  const payload = payloadFor(o, cfg, stage, options);
  const reserved = live?.reservation ?? ceiling(cfg, stage),
    createdAt = new Date();
  const costKey = await (live ? reserveLiveAI : reserveAI)(
    c,
    owner,
    s,
    reserved,
    createdAt,
    stage,
    key,
    cfg,
    live,
  );
  if (!costKey) return false;
  const { insertedId } = await c.ai.insertOne({
    result: o._id,
    ...(live ? { liveId: live.id, attempt: key } : {}),
    model,
    stage,
    createdAt,
    status: "Reserved",
    pricing: rates[model],
    amount: reserved,
    reserved,
  });
  await c.results.updateOne(query, {
    $set: { aiState: "Attempted", attemptStage: stage },
  });
  let cost = reserved,
    reported = false;
  try {
    check(
      await c.state.findOne(
        live ? liveGuard(owner, new Date(), live) : active(owner, new Date()),
      ),
      "Discovery halted",
    );
    const res = await send(payload);
    verifyResponseModel(res, model);
    const tokens = usageFor(model, res.usage);
    cost = tokens.amount;
    await c.state.updateOne(
      { _id: "pilot", ...(live ? { "live.id": live.id } : {}) },
      {
        $inc: {
          [costKey]: cost - reserved,
          ...(live ? { "live.spent": cost - reserved } : {}),
        },
      },
    );
    reported = true;
    await c.ai.updateOne(
      { _id: insertedId },
      { $set: { ...tokens, reported, resolvedModel: res.model } },
    );
    check(cost <= reserved, "Unexpected request cost");
    const { output, analysis } = parseOutput(responseText(res), stage, !!live);
    const ranking = [];
    if (stage === "advanced") {
      for (const ref of output.suitableOptions) {
        const item = options.find((_, i) => "P" + i === ref);
        check(item, "Unknown inventory reference");
        ranking.push(optionKey(item));
      }
    }
    const event = {
      stage,
      model,
      pricing: rates[model],
      createdAt,
      amount: cost,
      output,
    };
    const patch = {
      rankingKeys: ranking,
      analysis,
      [stage]: output,
      aiState: "Classified",
      pendingAdvanced: false,
    };
    const events = [event];
    if (!o.history?.length && o.analysis && !o.screening && !o.advanced)
      events.unshift({ stage: "legacy", output: o.analysis });
    await c.results.updateOne(query, {
      $set: patch,
      $push: { history: { $each: events } },
    });
    await c.ai.updateOne({ _id: insertedId }, { $set: { status: "Complete" } });
    await c.state.updateOne(
      { _id: "pilot" },
      { $set: { ["lastSuccess." + stage]: { model, at: new Date() } } },
    );
    return true;
  } catch (e) {
    // Only a definitive denial permits retry. Timeouts retain the full reservation and fingerprint.
    const unavailable = !reported && [401, 403, 404].includes(e.http);
    if (unavailable) {
      const info = {
        model,
        checkedAt: new Date(),
        available: false,
        http: e.http,
      };
      await c.state.updateOne(
        { _id: "pilot", ["aiAttempts." + key]: true },
        {
          $set: { ["models." + stage]: info },
          ...(!live ? { $unset: { ["aiAttempts." + key]: "" } } : {}),
          $inc: {
            [costKey]: -reserved,
            ...(live ? { "live.spent": -reserved } : {}),
          },
        },
      );
      cost = 0;
    }
    await c.ai.updateOne(
      { _id: insertedId },
      {
        $set: {
          status: unavailable ? "Unavailable" : "Failed",
          amount: cost,
          reported,
        },
      },
    );
    await c.results.updateOne(query, {
      $set: {
        aiState: unavailable ? "Unavailable" : "Failed",
        pendingAdvanced: stage === "advanced" && unavailable,
      },
    });
    await log(
      c,
      "system",
      unavailable ? "Model unavailable" : "AI analysis failed",
      o._id,
    );
    return false;
  }
}
