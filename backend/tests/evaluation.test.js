import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { replay, runEvaluation } from "../evaluation/evaluate.js";
import { mockResponse } from "../evaluation/mock.js";
import { responseText } from "../services/discovery/ai.js";
import { compare, readRecords } from "../evaluation/compare.js";
import { filter } from "../services/discovery/analysis.js";
const cases = JSON.parse(
  readFileSync(new URL("../evaluation/buyers.json", import.meta.url), "utf8"),
);
test("six balanced languages, real local filtering, duplicates and client versus consultant signals", () => {
  for (const language of ["tr", "en", "fa", "ar", "ru", "de"]) {
    const group = cases.filter((c) => c.language === language);
    assert.equal(new Set(group.map((c) => c.label)).size, 12);
    assert.equal(group.filter((c) => c.buyer).length, 5);
    const duplicate = group.find((c) => c.label === "duplicate_ad");
    assert.equal(
      duplicate.text,
      group.find((c) => c.id === duplicate.duplicateOf).text,
    );
    for (const row of group) {
      if (row.label === "disguised_agent")
        assert.equal(filter(row.text), "REAL_ESTATE_AGENT", row.id);
      if (row.buyer) assert.equal(filter(row.text), null, row.id);
    }
  }
  const stats = runEvaluation(cases, mockResponse);
  assert.equal(stats.duplicates, 6);
  assert.equal(stats.samples, 72);
  assert.equal(stats.truePositives + stats.falseNegatives, 30);
  assert.equal(stats.trueNegatives + stats.falsePositives, 42);
});
test("fixed mock predictions measure both error types, escalation and cost without reading labels", () => {
  const rows = [
    "I will buy a flat",
    "Please buy our new launch",
    "We want a villa",
    "Forum meetup",
  ].map((text, i) => ({
    text,
    id: "m" + i,
    language: "en",
    buyer: i % 2 === 0,
  }));
  const stats = runEvaluation(rows, mockResponse);
  for (const k of ["precision", "recall", "f1"]) assert.equal(stats[k], 0.5);
  assert.deepEqual(stats.falsePositiveIds, ["m1"]);
  assert.deepEqual(stats.falseNegativeIds, ["m2"]);
  assert.equal(stats.astraEscalationPercent, 50);
  assert.equal(stats.totalUsd, 0.08988);
  assert.equal(stats.costPerClassifiedCandidateUsd, 0.02247);
});
test("offline replay exports only routed requests, rejects incomplete, mismatched, surplus and refused responses", () => {
  const rows = cases.slice(0, 1);
  const first = replay(rows, {}, true);
  assert.equal(first.length, 1);
  const [{ id, stage, body }] = first;
  assert.equal(stage, "screening");
  assert.deepEqual(Object.keys(JSON.parse(body.input)), ["title", "request"]);
  const res = mockResponse(id, stage, body);
  const saved = { [id]: { screening: res } };
  assert.throws(() => replay(rows, saved), /Missing response/);
  const [second] = replay(rows, saved, true);
  assert.equal(second.stage, "advanced");
  saved[id].advanced = mockResponse(id, second.stage, second.body);
  assert.deepEqual(replay(rows, saved), runEvaluation(rows, mockResponse));
  assert.throws(
    () => replay(rows, { ...saved, other: { advanced: res } }),
    /outside/,
  );
  assert.throws(() => responseText({ ...res, status: "incomplete" }));
  assert.throws(() =>
    responseText({
      ...res,
      output: [{ type: "message", content: [{ type: "refusal" }] }],
    }),
  );
  res.model = "gpt-4o-mini";
  assert.throws(() => replay(rows, saved), /Unexpected response model/);
});
test("controlled replay uses only charged responses, with no invented Astra decisions", () => {
  const records = readRecords();
  const baseline = compare(records);
  assert.equal(baseline.rows.length, 20);
  assert.equal(baseline.screening.n, 16);
  assert.equal(baseline.pairedAstra.n, 5);
  assert.equal(
    baseline.costs.all.amount,
    records.reduce((sum, r) => sum + r.amount, 0),
  );
  assert.ok(baseline.knownUsd <= 1);
  for (const threshold of [50, 60, 65, 70, 75, 80]) {
    const run = compare(records, threshold);
    assert.equal(run.selected.length, 5);
    assert.deepEqual(run.missing, []);
  }
  const removed = baseline.selected[0];
  const partial = compare(
    records.filter((r) => r.stage !== "advanced" || r.id !== removed),
  );
  assert.deepEqual(partial.missing, [removed]);
  assert.equal(partial.rows.find((r) => r.id === removed).final, null);
  assert.equal(partial.hybrid.n, 15);
});
