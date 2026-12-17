import {
  candidate,
  evaluate,
  similar,
} from "../services/discovery/analysis.js";
import {
  allowedSource,
  responseText,
  verifyResponseModel,
} from "../services/discovery/ai.js";
import {
  payloadFor,
  parseOutput,
} from "../services/discovery/classification.js";
import { config, check } from "../services/discovery/provider.js";
import { defaults } from "../services/discovery/store.js";
import { nextStage, policy, usageFor } from "../services/discovery/hybrid.js";

const cfg = config({});
const settings = defaults(cfg);
const routing = policy(settings, cfg);
const ratio = (a, b) => (b ? a / b : null);

// Evaluate routing without simulating a daily queue or calling any providers.
// The response provider receives sanitized inputs only, never ground truth.
export function runEvaluation(rows, respond, exportMissing = false) {
  const seen = [],
    requests = [],
    fp = [],
    fn = [];
  let tp = 0,
    tn = 0,
    screened = 0,
    advanced = 0,
    amount = 0,
    duplicates = 0;
  for (const row of rows) {
    const { id, language, text } = row;
    check(
      /^[a-z0-9]+$/.test(id) && typeof row.buyer === "boolean" && text?.trim(),
      "Invalid evaluation row",
    );
    const o = candidate(
      {
        link: "https://reddit.com/r/eval/comments/" + id + "/sample",
        snippet: text,
      },
      { source: "Reddit", language },
      settings,
    );
    check(
      o && !seen.some((x) => x._id === o._id),
      "Invalid or repeated evaluation ID",
    );
    o.possibleDuplicate = seen.find((x) => similar(x, o))?._id;
    if (o.possibleDuplicate) duplicates++;
    seen.push(o);
    let stage = allowedSource(o, settings) && nextStage(o, routing);
    while (stage) {
      const body = payloadFor(o, cfg, stage);
      const reply = respond(id, stage, body);
      if (!reply && exportMissing) {
        requests.push({ id, stage, body });
        break;
      }
      check(reply, "Missing response for " + id + " " + stage);
      verifyResponseModel(reply, body.model);
      const { output, analysis } = parseOutput(responseText(reply), stage);
      amount += usageFor(body.model, reply.usage).amount;
      if (stage === "screening") screened++;
      else advanced++;
      o[stage] = output;
      o.analysis = analysis;
      stage = nextStage(o, routing);
    }
    const predicted = evaluate(o).qualified;
    if (predicted && row.buyer) tp++;
    else if (predicted) fp.push(id);
    else if (row.buyer) fn.push(id);
    else tn++;
  }
  if (exportMissing) return requests;
  return {
    samples: rows.length,
    duplicates,
    screened,
    advanced,
    truePositives: tp,
    trueNegatives: tn,
    falsePositives: fp.length,
    falseNegatives: fn.length,
    falsePositiveIds: fp,
    falseNegativeIds: fn,
    precision: ratio(tp, tp + fp.length),
    recall: ratio(tp, tp + fn.length),
    f1: ratio(2 * tp, 2 * tp + fp.length + fn.length),
    totalUsd: amount / 1e9,
    costPerClassifiedCandidateUsd: ratio(amount / 1e9, screened),
    astraEscalationPercent: ratio(100 * advanced, screened),
  };
}

export function replay(rows, responses, exportMissing = false) {
  const keys = new Set(
    Object.entries(responses).flatMap(([id, stages]) =>
      Object.keys(stages).map((stage) => id + "/" + stage),
    ),
  );
  const result = runEvaluation(
    rows,
    (id, stage) => {
      if (!keys.delete(id + "/" + stage)) return;
      return responses[id][stage];
    },
    exportMissing,
  );
  check(!keys.size, "Unexpected response outside the hybrid route");
  return result;
}
