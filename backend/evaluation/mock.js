import { schemaFor } from "../services/discovery/classification.js";

// Deliberately simple keyword fixture. No labels or sample IDs inform predictions.
export function mockResponse(_id, stage, body) {
  const text = JSON.parse(body.input).request.toLowerCase();
  const lease =
    /looking to rent|kiralık|دنبال اجاره|للإيجار|в аренду на|mietwohnung/.test(
      text,
    );
  const purchase =
    /buy|purchase|satın al|almak|خرید|شراء|للشراء|куплю|купить|kaufen|kauf/.test(
      text,
    );
  const advanced = stage === "advanced";
  const output = {
    ...Object.fromEntries(schemaFor(stage).required.map((k) => [k, null])),
    ...(advanced ? { preferredDistricts: [], suitableOptions: [] } : {}),
    classification: lease
      ? "RENTAL_REQUEST"
      : purchase
        ? "POTENTIAL_DIRECT_BUYER"
        : "IRRELEVANT",
    purchaseIntent: purchase && !lease,
    language: "unknown",
    score: purchase ? 80 : 25,
    confidence: 65,
    evidence: "Mock keyword check",
    reason: "Synthetic fixture",
    requiresVerification: true,
  };
  return {
    model: body.model,
    status: "completed",
    output: [
      {
        type: "message",
        content: [{ type: "output_text", text: JSON.stringify(output) }],
      },
    ],
    usage: advanced
      ? {
          input_tokens: 1800,
          input_tokens_details: { cache_write_tokens: 1000 },
          output_tokens: 700,
        }
      : { input_tokens: 1200, output_tokens: 300 },
  };
}
