import { appendFileSync, existsSync } from "node:fs";
import { MongoClient } from "mongodb";
import { resolveMongoDatabaseConfig } from "../config/databaseConfig.js";
import { cohort, shortlist, analyzeSample } from "../evaluation/controlled.js";
import { collections, current, defaults } from "../services/discovery/store.js";
import {
  check,
  config,
  dayKey,
  DiscoveryError,
} from "../services/discovery/provider.js";
import {
  policy,
  resolveModels,
  nextStage,
  enabled,
  modelFor,
} from "../services/discovery/hybrid.js";
import { probe } from "../services/discovery/ai.js";

const journal = new URL("../evaluation/controlled.jsonl", import.meta.url);
const save = (r) =>
  appendFileSync(journal, JSON.stringify(r) + "\n", {
    mode: 0o600,
    flush: true,
  });
async function run(c) {
  const day = dayKey(),
    state = await current(c);
  check(
    state?.status === "Idle" && !state.buyerEvalV1 && !existsSync(journal),
    "Evaluation already attempted or pilot not idle",
  );
  const settings = state.settings,
    cfg = resolveModels(config(), settings),
    p = policy(settings, cfg);
  check(
    cfg.ai && p.mode === "hybrid" && p.threshold === 75,
    "Policy unavailable",
  );
  const entries = cohort(settings);
  for (const stage of ["screening", "advanced"]) {
    const rows =
      stage === "screening"
        ? entries.filter((e) => nextStage(e.post, p) === stage)
        : shortlist(entries, p);
    if (!rows.length || !enabled(cfg, p, stage)) break;
    check(
      (await probe(modelFor(cfg, stage))).available,
      "Metadata unavailable",
    );
    for (const entry of rows) {
      const r = await analyzeSample(c, entry, stage, day, save);
      console.log(
        r.id,
        stage,
        entry.post[stage].classification,
        r.input,
        r.output,
        r.amount / 1e9,
        r.ms,
      );
    }
  }
}
let client;
try {
  if (process.argv.length === 3 && process.argv[2] === "--execute-once") {
    const database = await resolveMongoDatabaseConfig();
    client = new MongoClient(database.url, {
      retryWrites: false,
      serverSelectionTimeoutMS: 10000,
    });
    await client.connect();
    const { state, ai } = collections(client.db(database.databaseName));
    await run({ state, ai });
  } else {
    for (const { id, post } of cohort(defaults(config({}))))
      console.log(
        id,
        post.possibleDuplicate ? "duplicate" : post.block || "screening",
      );
  }
} catch (error) {
  console.error(
    "Stopped safely",
    error instanceof DiscoveryError ? error.message : error.name,
    error.http ?? error.code ?? "",
  );
  process.exitCode = 1;
} finally {
  await client?.close();
}
