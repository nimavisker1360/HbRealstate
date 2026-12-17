import { readFileSync } from "node:fs";
import { runEvaluation, replay } from "../evaluation/evaluate.js";
import { check } from "../services/discovery/provider.js";

const rows = JSON.parse(
  readFileSync(new URL("../evaluation/buyers.json", import.meta.url), "utf8"),
);
const [mode, file, ...extra] = process.argv.slice(2);
check(
  !extra.length &&
    ((mode === "--mock" && !file) ||
      mode === "--requests" ||
      (mode === "--responses" && file)),
  "Choose --mock, --requests [file.json] or --responses file.json",
);
if (mode === "--mock") {
  const { mockResponse } = await import("../evaluation/mock.js");
  console.log(
    JSON.stringify(
      {
        mode: "MOCK — synthetic tokens and predictions",
        ...runEvaluation(rows, mockResponse),
      },
      null,
      2,
    ),
  );
} else {
  const saved = file ? JSON.parse(readFileSync(file, "utf8")) : {};
  const result = replay(rows, saved, mode === "--requests");
  console.log(
    JSON.stringify(
      mode === "--requests"
        ? result
        : { mode: "REPLAY — supplied Responses data", ...result },
      null,
      2,
    ),
  );
}
