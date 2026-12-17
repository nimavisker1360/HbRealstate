import { test } from "node:test";
import assert from "node:assert/strict";
import { candidate, filter } from "../services/discovery/analysis.js";
import {
  schemaFor,
  parseOutput,
  payloadFor,
} from "../services/discovery/classification.js";
import {
  escalate,
  policy,
  validatePolicy,
  enabled,
  ceiling,
  usageFor,
  nextStage,
  priority,
} from "../services/discovery/hybrid.js";
import { config } from "../services/discovery/provider.js";
import { defaults } from "../services/discovery/store.js";
import { attemptKey } from "../services/discovery/ai.js";

const cfg = { ...config({}), ai: true };
const settings = defaults(cfg);
const cases = {
  en: [
    "Looking for an apartment for sale near Akbati. Budget USD 320000",
    "I want to invest in two flats in Istanbul this spring",
    "Can anyone recommend a licensed realtor to help me buy?",
    "Need an office for my company in Esenyurt",
    "Looking to buy land in Avcilar",
    "I need a place to rent for a year",
    "Our agency offers luxury apartments. Guaranteed returns. Call us",
    "Selling my house with sea views",
    "Owners only, looking for a home",
    "Car for sale, low mileage",
    "We are hiring sales staff",
    "Istanbul prices? Thinking about a move",
    "100% ROI in three months, last units!",
  ],
  tr: [
    "Bahçeşehir'de satılık 2+1 arıyorum, 8000000 TL",
    "Yatırım amaçlı iki konut almak istiyorum",
    "Güvenilir emlak danışmanı arıyorum",
    "Şirket için ofis satın alacağım",
    "Avcılar'da arsa arıyorum",
    "Kiralık daire bakıyorum",
    "Emlak ofisimiz yeni projeler sunuyor",
    "Dairemi satıyorum, deniz manzaralı",
    "Aracısız ev arıyorum",
    "Arabamı satıyorum",
    "Personel aranıyor",
    "Koza Mahallesi nasıl bir yer?",
    "Son üç daire, yüzde yüz kazanç fırsatı",
  ],
  fa: [
    "دنبال خرید آپارتمان در استانبول هستم",
    "برای سرمایه گذاری در اسنیورت خانه می‌خواهم",
    "برای خرید خانه دنبال مشاور املاک هستم",
    "نیاز به خرید دفتر اداری دارم",
    "زمین برای ساخت می‌خواهم",
    "خانه برای اجاره می‌خواهم",
    "مشاور املاک هستم برای پروژه جدید تماس بگیرید",
    "خانه ام را می فروشم",
    "فقط مالک پیام بدهد",
    "فروش خودرو کم کارکرد",
    "استخدام کارمند فروش",
    "نظرتان درباره آکباتی چیست؟",
    "سود تضمینی فقط امروز",
  ],
  ar: [
    "أريد شراء شقة في إسطنبول",
    "أبحث عن عقار للاستثمار في تركيا",
    "أبحث عن وسيط عقاري للشراء",
    "أريد شراء مكتب للشركة",
    "أريد شراء أرض للبناء",
    "أبحث عن شقة للإيجار",
    "نحن وكالة عقارية نقدم عروضا مميزة",
    "أبيع شقتي في اسطنبول",
    "أبحث عن بيت من المالك",
    "سيارة للبيع بحالة ممتازة",
    "مطلوب موظف مبيعات",
    "كيف هي الأسعار في إسطنبول",
    "عائد مضمون آخر فرصة اليوم",
  ],
  ru: [
    "Куплю квартиру 2+1 в Стамбуле",
    "Ищу объект для инвестиций в Стамбуле",
    "Посоветуйте риэлтора для покупки жилья",
    "Куплю офис в центре",
    "Куплю участок земли",
    "Сниму жилье на год",
    "Наше агентство предлагает квартиры",
    "Продам квартиру в новостройке",
    "Куплю без посредников",
    "Продам авто недорого",
    "Вакансия менеджера по продажам",
    "Как вам жизнь в Стамбуле",
    "Только сегодня гарантированный доход",
  ],
  de: [
    "Suche Eigentumswohnung in Istanbul",
    "Ich möchte in Immobilien investieren",
    "Suche Makler für Wohnungskauf",
    "Ich will ein Büro kaufen",
    "Suche Bauland in Istanbul",
    "Wohnung zur Miete gesucht",
    "Unser Maklerbüro bietet Wohnungen an",
    "Verkaufe meine Wohnung",
    "Wohnung gesucht ohne Makler",
    "Auto zu verkaufen",
    "Wir stellen ein",
    "Wie ist die Lage in Istanbul",
    "Nur heute sichere Rendite",
  ],
};
const expectations = [
  [null, "POTENTIAL_DIRECT_BUYER", 81, true],
  [null, "POTENTIAL_INVESTOR", 60, true],
  [null, "AGENT_SEEKER", 80, true],
  [null, "COMMERCIAL_BUYER", 77, true],
  [null, "LAND_BUYER", 78, true],
  [null, "RENTAL_REQUEST", 86, false],
  ["REAL_ESTATE_AGENT"],
  ["PROPERTY_SELLER"],
  ["OWNER_ONLY"],
  ["UNRELATED"],
  ["UNRELATED"],
  [null, "UNCERTAIN", 28, true],
  [null, "ADVERTISEMENT", 95, false],
];
const mock = (stage, fields) => ({
  ...Object.fromEntries(schemaFor(stage).required.map((k) => [k, null])),
  ...(stage === "advanced"
    ? { preferredDistricts: [], suitableOptions: [] }
    : {}),
  language: "en",
  score: 60,
  confidence: 70,
  evidence: "Explicit request",
  reason: "Check with a person",
  classification: "AGENT_SEEKER",
  requiresVerification: true,
  ...fields,
});
for (const [language, texts] of Object.entries(cases)) {
  texts.forEach((title, i) =>
    test(language + " " + i + " local filter + simulated routing", () => {
      const row = {
        title: "<b>" + title + "</b>",
        link: "https://reddit.com/r/test/comments/abc123/title/?utm_source=ad",
      };
      const o = candidate(row, { source: "Reddit", language }, settings);
      const [block, classification, score, route] = expectations[i];
      assert.equal(o.block, block, title);
      assert.equal(o.title, title);
      assert.equal(
        o._id,
        candidate(
          { ...row, link: row.link.replace("utm_source=ad", "utm_source=x") },
          { source: "Reddit", language },
          settings,
        )._id,
      );
      if (block) return assert.equal(nextStage(o, policy(settings, cfg)), null);
      const reply = mock("screening", {
        language,
        classification,
        score,
        investmentEvidence: i === 1 ? title : null,
      });
      const { output } = parseOutput(JSON.stringify(reply), "screening");
      assert.equal(output.classification, classification);
      assert.equal(escalate(output, 75), route);
      assert.equal(
        nextStage({ ...o, screening: output }, policy(settings, cfg)),
        route ? "advanced" : null,
      );
    }),
  );
}
test("route boundaries, server caps, explicit mode and legacy configuration", () => {
  for (const [score, buy, expected] of [
    [49, true, false],
    [50, false, false],
    [50, true, true],
    [74, false, false],
    [75, false, true],
    [100, false, true],
  ]) {
    assert.equal(
      escalate(mock("screening", { score, purchaseIntent: buy }), 75),
      expected,
    );
  }
  assert.equal(escalate(mock("screening", { score: 75 }), 85), false);
  assert.equal(
    escalate(
      mock("screening", { classification: "OWNER_ONLY", score: 99 }),
      75,
    ),
    false,
  );
  assert.equal(config({ HB_AI_MODEL: "legacy" }).model, "legacy");
  assert.equal(ceiling({ ...cfg, advancedModel: "unknown" }, "advanced"), 0);
  assert.equal(config({ HB_AI_MONTHLY_BUDGET_USD: "500" }).budget, 5);
  for (const bad of [
    { budget: 5.01 },
    { advancedLimit: 6 },
    { screeningLimit: -1 },
    { threshold: 49 },
    { mode: "maybe" },
  ])
    assert.throws(() => validatePolicy({ ...settings, ...bad }, cfg));
  for (const mode of ["disabled", "screening", "advanced", "hybrid"]) {
    const p = policy({ ...settings, mode }, cfg);
    for (const k of ["screening", "advanced"])
      assert.equal(enabled(cfg, p, k), mode === k || mode === "hybrid");
  }
  assert.ok(
    priority({ title: "Buy in Küçükçekmece" }) >
      priority({ title: "Buy a home" }),
  );
});
test("privacy and unsupported sources", () => {
  const row = {
    title: "<script>secret()</script>Buy a flat 7500000 TRY",
    snippet: "<div>@person hi hello@example.org +90 555 123 4567</div>",
    link: "https://expat.com/forum/topic?id=1234",
  };
  assert.equal(candidate(row, { source: "Unknown" }, settings), undefined);
  const o = candidate(row, { source: "Public" }, settings);
  assert.match(o.title, /7500000 TRY/);
  assert.doesNotMatch(
    JSON.stringify(payloadFor(o, cfg, "advanced")),
    /secret\(\)|555|example\.org|@person|expat\.com|<div>/,
  );
  assert.equal(
    attemptKey(o, "advanced", "model"),
    attemptKey({ ...o, url: "different" }, "advanced", "model"),
  );
  assert.notEqual(
    attemptKey(o, "advanced", "model"),
    attemptKey({ ...o, requirements: { city: "Bursa" } }, "advanced", "model"),
  );
  assert.equal(
    filter("Does anyone know an agent? Looking for property for sale"),
    null,
  );
});
test("strict output validation rejects unknown keys, invalid flags, types, ranges and JSON", () => {
  for (const bad of [
    { classification: "VERIFIED" },
    { score: 101 },
    { evidence: 5 },
    { foo: 1 },
    { confidence: 2.2 },
    { requiresVerification: false },
    { preferredDistricts: [{}] },
    { currency: "eur" },
    { budgetMin: 20, budgetMax: 5 },
  ]) {
    assert.throws(() =>
      parseOutput(JSON.stringify(mock("advanced", bad)), "advanced"),
    );
  }
  assert.throws(() => parseOutput("{notJson", "screening"));
  const o = parseOutput(
    JSON.stringify(
      mock("advanced", { ownerOnly: true, responseDraft: "Contact" }),
    ),
    "advanced",
  );
  assert.equal(o.analysis.classification, "OWNER_ONLY");
  assert.equal(o.output.responseDraft, null);
});
test("cache reads, writes and inclusive reasoning charges, safe maximum", () => {
  const usage = {
    input_tokens: 1000,
    output_tokens: 200,
    input_tokens_details: { cached_tokens: 400, cache_write_tokens: 300 },
    output_tokens_details: { reasoning_tokens: 100 },
  };
  assert.equal(config({ HB_AI_MODEL: "gpt-4o-mini" }).model, "gpt-6-luna");
  assert.equal(ceiling({ ...cfg, model: "gpt-4o-mini" }, "screening"), 0);
  assert.equal(usageFor(cfg.model, usage).amount, 171500);
  const breakdown = { ttl_30m_tokens: 200, ttl_12h_tokens: 100 };
  const detail = {
    ...usage.input_tokens_details,
    cache_write_tokens_details: breakdown,
  };
  assert.equal(
    usageFor(cfg.model, { ...usage, input_tokens_details: detail }).amount,
    184000,
  );
  assert.throws(() =>
    usageFor(cfg.model, {
      ...usage,
      input_tokens_details: { ...detail, cache_write_tokens: 299 },
    }),
  );
  const u = usageFor(cfg.advancedModel, usage);
  assert.equal(u.amount, 13560000);
  assert.equal(ceiling(cfg, "advanced"), 210880000);
  assert.equal(ceiling(cfg, "screening"), 1524000);
  assert.equal(
    usageFor("gpt-4o-mini", {
      prompt_tokens: 1000,
      completion_tokens: 100,
      prompt_tokens_details: { cached_tokens: 500 },
    }).amount,
    172500,
  );
  for (const bad of [
    { input_tokens: 0 },
    { output_tokens: 1 },
    { output_tokens: 1.2 },
    { input_tokens: 100 },
  ])
    assert.throws(() => usageFor(cfg.advancedModel, { ...usage, ...bad }));
});
