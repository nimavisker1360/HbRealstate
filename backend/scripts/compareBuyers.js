// Offline only. No credentials, HTTP calls or database connections.
import { compare, readRecords } from "../evaluation/compare.js";
const records = readRecords();
const { rows, ...summary } = compare(records);
const thresholds = [50, 60, 65, 70, 75, 80].map((threshold) => {
  const { eligible, selected, missing, knownUsd, full } = compare(
    records,
    threshold,
  );
  return { threshold, eligible, selected, missing, knownUsd, full };
});
console.log(
  JSON.stringify(
    {
      summary,
      thresholds,
      examples: rows.map(
        ({
          id,
          language,
          label,
          buyer,
          text,
          local,
          luna,
          astra,
          post,
          decision,
          final,
        }) => ({
          id,
          language,
          label,
          buyer,
          text,
          local,
          luna: post.screening,
          astra: post.advanced,
          decision,
          correct: final === null ? null : final === buyer,
          charges: [luna, astra]
            .filter(Boolean)
            .map(({ model, input, output, reasoning, amount, ms }) => ({
              model,
              input,
              output,
              reasoning,
              amount,
              ms,
            })),
        }),
      ),
    },
    null,
    2,
  ),
);
