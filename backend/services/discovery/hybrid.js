import { check, modes } from "./provider.js";
import { evaluate, normalize } from "./analysis.js";

// Standard global text pricing in USD per million tokens. No tools, long contexts or Fast mode.
export const rates = {
  "gpt-4o-mini": { input: 0.15, cached: 0.075, output: 0.6, write: 0.15 },
  "gpt-6.3-astra": { input: 8, cached: 0.4, output: 40, write: 10 },
};
export const stages = ["screening", "advanced"];
export const budgets = {
  screening: { input: 8192, output: 1000 },
  advanced: { input: 12288, output: 2200 },
};

export function policy(settings, cfg) {
  const mode =
    settings.aiEnabled === false || cfg.mode === "disabled"
      ? "disabled"
      : (settings.mode ?? cfg.mode);
  return {
    mode,
    aiEnabled: mode !== "disabled",
    threshold: settings.threshold ?? cfg.threshold,
    screeningLimit: Math.min(
      settings.screeningLimit ?? cfg.screeningLimit,
      cfg.screeningLimit,
    ),
    advancedLimit: Math.min(
      settings.advancedLimit ?? cfg.advancedLimit,
      cfg.advancedLimit,
    ),
    budget: Math.min(5, settings.budget ?? cfg.budget, cfg.budget),
  };
}

export function validatePolicy(s, cfg) {
  const p = policy(s, cfg);
  check(modes.includes(s.mode ?? p.mode) && typeof s.aiEnabled === "boolean");
  for (const key of ["screeningLimit", "advancedLimit", "threshold"]) {
    const value = s[key] ?? p[key];
    check(
      Number.isSafeInteger(value) &&
        value >= (key === "threshold" ? 50 : 0) &&
        value <= (key === "threshold" ? 100 : cfg[key]),
      "Invalid AI limit or threshold",
    );
  }
  check(
    Number.isFinite(s.budget) && s.budget >= 0 && s.budget <= cfg.budget,
    "Monthly AI budget exceeds server limit",
  );
  return p;
}
export const modelFor = (cfg, stage) =>
  stage === "advanced" ? cfg.advancedModel : cfg.model;
export function enabled(cfg, p, stage) {
  return (
    cfg.ai &&
    (p.mode === "hybrid" || p.mode === stage) &&
    p[stage + "Limit"] > 0 &&
    ceiling(cfg, stage) > 0 &&
    p.budget > 0
  );
}

// All reservations and actual charges are integer billionths of a dollar.
export function ceiling(cfg, stage) {
  const model = modelFor(cfg, stage);
  if (model !== (stage === "advanced" ? "gpt-6.3-astra" : "gpt-4o-mini"))
    return 0;
  const rate = rates[model],
    max = budgets[stage];
  return Math.ceil(1000 * (max.input * rate.write + max.output * rate.output));
}

export function usageFor(model, usage) {
  const rate = rates[model];
  const input = usage?.input_tokens ?? usage?.prompt_tokens;
  const output = usage?.output_tokens ?? usage?.completion_tokens;
  const detail = usage?.input_tokens_details ?? usage?.prompt_tokens_details;
  const cached = detail?.cached_tokens ?? 0;
  const write = detail?.cache_write_tokens ?? 0;
  const longWrite = detail?.cache_write_tokens_details?.ttl_12h_tokens ?? 0;
  const reasoning =
    (usage?.output_tokens_details ?? usage?.completion_tokens_details)
      ?.reasoning_tokens ?? 0;
  check(
    rate &&
      [input, output, cached, write, reasoning, longWrite].every(
        (n) => Number.isSafeInteger(n) && n >= 0,
      ) &&
      input > 0 &&
      input >= cached + write &&
      output >= reasoning &&
      write >= longWrite,
    "Invalid token accounting",
  );
  const amount = Math.ceil(
    1000 *
      ((input - cached - write) * rate.input +
        cached * rate.cached +
        (write - longWrite) * rate.write +
        longWrite * rate.input * 2.5 +
        output * rate.output),
  );
  return { input, output, cached, write, longWrite, reasoning, amount };
}

const excluded = new Set([
  "OWNER_ONLY",
  "REAL_ESTATE_AGENT",
  "SELLER",
  "ADVERTISEMENT",
  "RENTAL_REQUEST",
  "IRRELEVANT",
  "DUPLICATE",
  "PROPERTY_SELLER",
  "UNRELATED",
  "SPAM",
]);
export function eligible(o) {
  const a = o.advanced ?? o.screening ?? o.analysis;
  return (
    !o.block &&
    !o.crmId &&
    !o.possibleDuplicate &&
    !["Rejected", "Duplicate"].includes(o.status) &&
    !excluded.has(o.analysis?.classification) &&
    !excluded.has(a?.classification) &&
    !a?.ownerOnly &&
    !a?.advertisement &&
    !a?.duplicated
  );
}
export function escalate(a, threshold) {
  return (
    !!a &&
    !excluded.has(a.classification) &&
    !a.ownerOnly &&
    !a.advertisement &&
    !a.duplicated &&
    (a.classification === "UNCERTAIN" ||
      a.score >= threshold ||
      (a.score >= 50 &&
        (a.purchaseIntent === true || !!a.investmentEvidence?.trim())))
  );
}

export function nextStage(o, p) {
  if (
    !eligible(o) ||
    o.advanced ||
    o.aiState === "Attempted" ||
    o.aiState === "Failed"
  )
    return null;
  if (o.pendingAdvanced || p.mode === "advanced") return "advanced";
  if (o.screening)
    return escalate(o.screening, p.threshold) ? "advanced" : null;
  if (o.analysis) return evaluate(o).qualified ? "advanced" : null;
  return "screening";
}

export function priority(o) {
  const t = normalize(
    [o.title, o.description, o.screening?.city, o.screening?.district].join(
      " ",
    ),
  );
  const local =
    /istanbul|esenyurt|beylikduzu|bahcesehir|basaksehir|buyukcekmece|avcilar|kucukcekmece|akbati|koza mah|استانبول|اسطنبول|стамбул/.test(
      t,
    );
  const intent =
    /buy|purchas|invest|almak|satilik|yatirim|خرید|شراء|куплю|купить|kaufen/.test(
      t,
    );
  return (
    (o.screening?.score ?? (o.analysis ? evaluate(o).score : 0)) * 10 +
    (local ? 5 : 0) +
    (intent ? 3 : 0)
  );
}
