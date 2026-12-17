import { readFileSync } from "node:fs";
import { evaluate } from "../services/discovery/analysis.js";
import { check, config } from "../services/discovery/provider.js";
import { defaults } from "../services/discovery/store.js";
import { modelFor, nextStage, usageFor } from "../services/discovery/hybrid.js";
import { cohort, applyResponse, shortlist } from "./controlled.js";

const cfg = config({});
export function score(rows, field) {
  const judged = rows.filter((r) => r[field] != null);
  const fp = judged.filter((r) => !r.buyer && r[field]).map((r) => r.id);
  const fn = judged.filter((r) => r.buyer && !r[field]).map((r) => r.id);
  const tp = judged.filter((r) => r.buyer && r[field]).length;
  const tn = judged.length - tp - fp.length - fn.length;
  const ratio = (n, d) => (d ? n / d : null);
  return {
    n: judged.length,
    tp,
    tn,
    fp,
    fn,
    precision: ratio(tp, tp + fp.length),
    recall: ratio(tp, tp + fn.length),
    f1: ratio(2 * tp, 2 * tp + fp.length + fn.length),
  };
}
export function compare(records, threshold = 75) {
  const p = { ...cfg, threshold };
  const cases = JSON.parse(
    readFileSync(new URL("./buyers.json", import.meta.url), "utf8"),
  );
  const rows = cohort(defaults(cfg)).map(({ id, post }) => {
    const test = cases.find((x) => x.id === id);
    const local = post.possibleDuplicate ? "DUPLICATE" : post.block;
    const luna = records.find(
      (r) => r.id === id && r.stage === "screening" && r.status === "Complete",
    );
    check(!local || !luna, "Filtered input sent");
    const screening = luna
      ? applyResponse(post, "screening", luna.reply, cfg.model).qualified
      : null;
    return {
      ...test,
      post,
      local,
      luna,
      screening,
      routed: nextStage(post, p) === "advanced",
    };
  });
  const selected = shortlist(rows, p);
  const missing = [];
  for (const r of rows) {
    r.final = r.local ? false : r.screening;
    if (selected.includes(r)) {
      r.astra = records.find(
        (a) =>
          a.id === r.id && a.stage === "advanced" && a.status === "Complete",
      );
      if (r.astra)
        r.final = applyResponse(
          r.post,
          "advanced",
          r.astra.reply,
          cfg.advancedModel,
        ).qualified;
      else {
        r.final = null;
        missing.push(r.id);
      }
    }
    r.decision =
      r.final == null ? "UNKNOWN" : r.local || evaluate(r.post).classification;
  }
  const screened = rows.filter((r) => r.luna);
  const paired = rows.filter((r) => r.astra);
  const calls = rows.flatMap((r) => [r.luna, r.astra]).filter(Boolean);
  const amount = calls.reduce((sum, r) => sum + r.amount, 0);
  const costs = {};
  for (const stage of ["screening", "advanced", "all"]) {
    const items = calls.filter((r) => stage === "all" || r.stage === stage);
    const totals = Object.fromEntries(
      ["amount", "input", "output", "cached", "write", "reasoning", "ms"].map(
        (k) => [k, items.reduce((sum, t) => sum + t[k], 0)],
      ),
    );
    costs[stage] = {
      n: items.length,
      ...totals,
      meanMs: items.length ? totals.ms / items.length : null,
    };
  }
  return {
    rows,
    threshold,
    eligible: rows.filter((r) => r.routed).length,
    selected: selected.map((r) => r.id),
    missing,
    knownUsd: amount / 1e9,
    costs,
    screening: score(screened, "screening"),
    hybrid: score(screened, "final"),
    full: score(rows, "final"),
    pairedLuna: score(paired, "screening"),
    pairedAstra: score(paired, "final"),
  };
}

export function readRecords() {
  const events = readFileSync(
    new URL("./controlled.jsonl", import.meta.url),
    "utf8",
  )
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const records = Array.from(
    new Map(events.map((r) => [r.id + "/" + r.stage, r])).values(),
  );
  for (const r of records) {
    check(
      r.status === "Complete" && r.model === modelFor(cfg, r.stage),
      "Incomplete evaluation",
    );
    const tokens = usageFor(r.model, r.reply.usage);
    check(
      Object.keys(tokens).every((k) => tokens[k] === r[k]),
      "Cost or token mismatch",
    );
  }
  return records;
}
