import { readFileSync } from "node:fs";
import {
  candidate,
  similar,
  evaluate,
} from "../services/discovery/analysis.js";
import {
  allowedSource,
  complete,
  responseText,
  verifyResponseModel,
} from "../services/discovery/ai.js";
import {
  payloadFor,
  parseOutput,
} from "../services/discovery/classification.js";
import {
  ceiling,
  nextStage,
  policy,
  priority,
  resolveModels,
  usageFor,
} from "../services/discovery/hybrid.js";
import { check, config, dayKey, hash } from "../services/discovery/provider.js";
import {
  current,
  locked,
  reserveEvaluation,
} from "../services/discovery/store.js";

export const sample = [
  "tr12",
  "en12",
  "fa3",
  "ar12",
  "ru3",
  "ru10",
  "de12",
  "tr1",
  "tr3",
  "en3",
  "en2",
  "en6",
  "en7",
  "fa4",
  "ar8",
  "tr5",
  "de5",
  "ar6",
  "ru9",
  "fa6",
];
export function cohort(settings) {
  const data = JSON.parse(
    readFileSync(new URL("./buyers.json", import.meta.url), "utf8"),
  );
  check(
    hash(JSON.stringify(data)) ===
      "2b5142b919dcfcb2fcb4533babc9527899760db240c558731cfafd433b9b08aa",
    "Unrecognized dataset",
  );
  const seen = [];
  return sample.map((id) => {
    const { language, text } = data.find((row) => row.id === id);
    const post = candidate(
      {
        link: "https://reddit.com/r/eval/comments/" + id + "/sample",
        snippet: text,
      },
      { source: "Reddit", language },
      settings,
    );
    check(post, "Source disabled");
    post.possibleDuplicate = seen.find((x) => similar(x, post))?._id;
    seen.push(post);
    return { id, post };
  });
}

export function applyResponse(post, stage, reply, model) {
  verifyResponseModel(reply, model);
  const { output, analysis } = parseOutput(responseText(reply), stage);
  check(!output.suitableOptions?.length, "Unexpected inventory reference");
  Object.assign(post, { [stage]: output, analysis });
  return evaluate(post);
}

export function shortlist(rows, p) {
  return rows
    .filter(({ post }) => nextStage(post, p) === "advanced")
    .sort((a, b) => priority(b.post) - priority(a.post))
    .slice(0, Math.min(5, p.advancedLimit));
}

// The server ledger is the only shared resource. No result, customer, property,
// pilot lifecycle, API route or search job participates in this CLI experiment.
export async function analyzeSample(c, entry, stage, expectedDay, save) {
  return locked(c, async (owner) => {
    const state = await current(c);
    const settings = state.settings,
      cfg = resolveModels(config(), settings);
    const p = policy(settings, cfg),
      { id, post } = entry;
    check(
      state.status === "Idle" &&
        state.owner === owner &&
        p.mode === "hybrid" &&
        p.threshold === 75,
      "Policy changed",
    );
    check(
      nextStage(post, p) === stage && allowedSource(post, settings),
      "Ineligible",
    );
    const body = payloadFor(post, cfg, stage, []);
    const reserved = ceiling(cfg, stage);
    const key = hash(stage + "|" + post.fingerprint);
    const createdAt = new Date();
    check(
      expectedDay === dayKey(createdAt) && reserved > 0,
      "Day or model changed",
    );
    const costKey = await reserveEvaluation(
      c,
      owner,
      settings,
      createdAt,
      stage,
      key,
      cfg,
    );
    check(costKey, "Budget, quota or one-time request limit");
    const item = {
      stage,
      model: body.model,
      createdAt,
      reserved,
      amount: reserved,
      status: "Reserved",
      evaluation: true,
    };
    const { insertedId } = await c.ai.insertOne({ ...item });
    const record = { ...item, id };
    save(record);
    const before = await current(c);
    check(
      before.status === "Idle" &&
        before.owner === owner &&
        +before.until > Date.now() + 61000 &&
        before.buyerEvalV1.amount <= 1e9 &&
        before.buyerEvalV1.attempts[key] === true &&
        dayKey() === expectedDay,
      "Guard changed",
    );
    const start = performance.now();
    let reply;
    try {
      reply = await complete(body, 60000);
      record.ms = Math.round(performance.now() - start);
      const { model, status, usage, output } = reply;
      record.reply = {
        model,
        status,
        usage,
        output: output
          ?.filter((x) => x.type === "message")
          .map((m) => ({
            type: m.type,
            content: m.content?.map((x) => ({ type: x.type, text: x.text })),
          })),
      };
      save(record);
      verifyResponseModel(reply, body.model);
      const tokens = usageFor(body.model, usage);
      check(tokens.amount <= reserved, "Charge outside reservation");
      const delta = tokens.amount - reserved;
      // Settle only once. A crash or a timeout keeps the full reservation.
      const settled = await c.state.updateOne(
        { _id: "pilot", owner, ["buyerEvalV1.attempts." + key]: true },
        {
          $inc: { [costKey]: delta, "buyerEvalV1.amount": delta },
          $set: { ["buyerEvalV1.attempts." + key]: "settled" },
        },
      );
      check(settled.matchedCount === 1, "Lease lost");
      Object.assign(record, {
        ...tokens,
        reported: true,
        resolvedModel: model,
      });
      applyResponse(post, stage, reply, body.model);
      record.status = "Complete";
    } catch (error) {
      record.ms ??= Math.round(performance.now() - start);
      record.status = "Failed";
      record.http = error.http ?? null;
      throw error;
    } finally {
      save(record);
      const { reply: discard, id: local, ...usage } = record;
      await c.ai.updateOne({ _id: insertedId }, { $set: usage });
    }
    return record;
  });
}
