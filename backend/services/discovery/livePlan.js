import { check, dayKey, hash } from "./provider.js";
import { allocation, sources, permittedDomains, markets } from "./templates.js";
import { normalize, safeUrl } from "./analysis.js";
import {
  enabled,
  policy,
  resolveModels,
  ceiling,
  budgets,
  rates,
  modelFor,
} from "./hybrid.js";
import { jobKey } from "./jobs.js";

export const templates = [
  [
    "tr",
    "Facebook",
    ["satılık daire arıyorum", "satılık ev arıyorum"],
    ["Esenyurt", "Beylikdüzü"],
  ],
  [
    "tr",
    "Facebook",
    ["daire satın almak istiyorum", "satılık daire arıyorum"],
    ["Bahçeşehir", "Başakşehir", "Akbatı"],
  ],
  [
    "tr",
    "Facebook",
    ["yatırımlık daire arıyorum", "yatırım için ev almak istiyorum"],
    ["İstanbul", "Esenyurt", "Beylikdüzü"],
  ],
  [
    "en",
    "Public",
    [
      "looking to buy an apartment",
      "I want to buy a property",
      "looking for a real estate agent to buy",
    ],
    ["Istanbul"],
  ],
  [
    "fa",
    "Public",
    ["دنبال خرید آپارتمان", "قصد خرید خانه دارم", "میخوام خونه بخرم"],
    ["استانبول", "اسنیورت", "بیلیک دوزو"],
  ],
  [
    "ar",
    "Public",
    ["أبحث عن شقة للشراء", "أريد شراء شقة", "أبحث عن عقار للاستثمار"],
    ["إسطنبول", "استانبول"],
  ],
  [
    "ru",
    "Public",
    ["куплю квартиру", "ищу квартиру для покупки", "хочу купить недвижимость"],
    ["Стамбул", "Эсеньюрт"],
  ],
].map(([language, source, phrases, places], position) => ({
  _id: hash("live:" + phrases[0]),
  language,
  source,
  phrases,
  places,
  position,
  enabled: true,
}));

const words = {
  tr: [
    "daire",
    "villa",
    "rezidans",
    "ticari gayrimenkul",
    "ofis",
    "arsa",
    "yatırım projesi",
    "otel",
    "satın almak istiyorum",
    "yatırım",
    "iş yeri",
    "arsa",
    "emlakçı arıyorum",
  ],
  en: [
    "apartment",
    "villa",
    "residence",
    "commercial property",
    "office",
    "land",
    "investment project",
    "hotel",
    "looking to buy",
    "invest",
    "commercial",
    "land",
    "looking for a real estate agent to buy",
  ],
  fa: [
    "آپارتمان",
    "ویلا",
    "رزیدانس",
    "ملک تجاری",
    "دفتر",
    "زمین",
    "پروژه سرمایه گذاری",
    "هتل",
    "دنبال خرید",
    "سرمایه گذاری",
    "تجاری",
    "زمین",
    "دنبال مشاور املاک برای خرید",
  ],
  ar: [
    "شقة",
    "فيلا",
    "سكن",
    "عقار تجاري",
    "مكتب",
    "أرض",
    "مشروع استثماري",
    "فندق",
    "أريد شراء",
    "استثمار",
    "تجاري",
    "أرض",
    "أبحث عن وكيل عقاري للشراء",
  ],
  ru: [
    "квартиру",
    "виллу",
    "резиденцию",
    "коммерческую недвижимость",
    "офис",
    "землю",
    "инвестиционный проект",
    "отель",
    "куплю",
    "инвестиции",
    "коммерческая",
    "земля",
    "ищу риэлтора для покупки",
  ],
};
export const properties = [
  "Apartment",
  "Villa",
  "Residence",
  "Commercial property",
  "Office",
  "Land",
  "Investment project",
  "Hotel",
];
export const types = [
  "Direct buyer",
  "Investor",
  "Commercial buyer",
  "Land buyer",
  "Buyer seeking an agent",
];
const ranges = { 1: "d", 3: "d3", 7: "w", 14: "w2", 30: "m" };
export const languages = Object.keys(words);
const phrase = (s, max = 60) => {
  check(
    typeof s === "string" &&
      s.trim() &&
      s.length <= max &&
      /^[\p{L}\p{M}\p{N} .’'،,+-]+$/u.test(s) &&
      !/\d{7}/.test(s),
    "Invalid phrase",
  );
  return s.trim();
};
export function liveTemplate(b) {
  check(
    languages.includes(b.language) &&
      Object.hasOwn(sources, b.source) &&
      typeof b.source === "string",
  );
  const text = phrase(b.phrase, 140);
  return {
    _id: hash(JSON.stringify([b.language, b.source, normalize(text)])),
    language: b.language,
    source: b.source,
    phrases: [text],
    places: [],
    custom: true,
    enabled: true,
    position: -Date.now(),
  };
}
export function filters(input = {}) {
  check(input && typeof input === "object" && !Array.isArray(input));
  const f = {
    country: "Turkey",
    city: "Istanbul",
    range: 14,
    maxSearches: 7,
    maxCost: 0.5,
    ...input,
  };
  check(
    Object.keys(f).every((k) =>
      [
        "country",
        "city",
        "district",
        "neighborhood",
        "property",
        "buyer",
        "min",
        "max",
        "currency",
        "language",
        "source",
        "range",
        "maxSearches",
        "maxCost",
      ].includes(k),
    ),
  );
  check(typeof f.country === "string" && Object.hasOwn(markets, f.country));
  for (const k of ["city", "district", "neighborhood"])
    f[k] = f[k] ? phrase(f[k]) : "";
  for (const [key, list] of Object.entries({
    property: properties,
    buyer: types,
    currency: ["USD", "TRY", "EUR", "GBP"],
    language: languages,
    source: Object.keys(sources),
  })) {
    f[key] ??= "";
    check(["", ...list].includes(f[key]));
  }
  check(
    Number.isInteger(f.range) &&
      ranges[f.range] &&
      Number.isInteger(f.maxSearches) &&
      f.maxSearches >= 1 &&
      f.maxSearches <= 7 &&
      Number.isFinite(f.maxCost) &&
      f.maxCost >= 0 &&
      f.maxCost <= 0.5,
  );
  for (const k of ["min", "max"])
    if (f[k] != null)
      check(
        Number.isSafeInteger(f[k]) && f[k] > 0 && f[k] <= 1e12 && f.currency,
        "Budget requires currency",
      );
  check((f.min ?? 0) <= (f.max ?? Infinity), "Invalid budget range");
  return f;
}
export function domainsFor(s, source) {
  if (!s.sources.includes(source)) return [];
  const allowed = permittedDomains(s).filter(
    (d) =>
      safeUrl("https://" + d) &&
      d.split(".").length >= 2 &&
      !["co.uk", "com.tr"].includes(d),
  );
  const site = sources[source].split("/")[0];
  return [...new Set(allowed.filter((d) => !site || d === site))].sort();
}
const group = (values) => {
  const q = values.map((v) => '"' + v + '"').join(" OR ");
  return values.length > 1 ? "(" + q + ")" : q;
};
function params(t, f, domains) {
  const w = words[t.language];
  const scope = domains
    .map((d) => "site:" + d + (d === "facebook.com" ? "/groups/" : ""))
    .join(" OR ");
  const local =
    f.country === "Turkey" &&
    normalize(f.city) === "istanbul" &&
    !f.district &&
    !f.neighborhood;
  const location =
    local && t.places.length
      ? [group(t.places)]
      : [
          f.country !== "Turkey" || !f.city ? f.country : "",
          f.city,
          f.district,
          f.neighborhood,
        ]
          .filter(Boolean)
          .map((v) => group([v]));
  const terms = t.custom || (!f.property && !f.buyer) ? [group(t.phrases)] : [];
  if (f.property || f.buyer) {
    const intent = types.indexOf(f.buyer);
    terms.push(group([w[intent === 4 ? 12 : 8]]));
    if (intent > 0 && intent < 4) terms.push(group([w[8 + intent]]));
    if (f.property) terms.push(group([w[properties.indexOf(f.property)]]));
  }
  if (f.min != null || f.max != null)
    terms.push((f.min ?? "") + ".." + (f.max ?? ""));
  if (f.currency)
    terms.push(group(f.currency === "TRY" ? ["TRY", "TL"] : [f.currency]));
  return {
    engine: "google",
    hl: t.language,
    gl: markets[f.country],
    google_domain: f.country === "Turkey" ? "google.com.tr" : "google.com",
    q: [
      domains.length > 1 ? "(" + scope + ")" : scope,
      ...terms,
      ...location,
    ].join(" "),
    tbs: "qdr:" + ranges[f.range],
    start: 0,
  };
}
// Include the most expensive cache-write class even if the provider selects it.
export function liveCeiling(cfg, stage) {
  const model = modelFor(cfg, stage),
    max = budgets[stage];
  if (!ceiling(cfg, stage)) return 0;
  return Math.ceil(
    1000 *
      (max.input * rates[model].longWrite + max.output * rates[model].output),
  );
}
export function buildPlan(s, cfg, list, input, target = null) {
  const f = filters(input),
    day = dayKey(),
    month = day.slice(0, 7);
  cfg = resolveModels(cfg, s.settings);
  const p = policy(s.settings, cfg);
  const balance = s.account
    ? Math.min(
        s.account.remaining,
        s.balance?.[hash(s.account.renewal || "unreported")] ?? Infinity,
      )
    : null;
  const daily = Math.max(0, cfg.daily - (s.days?.[day] || 0));
  const cap = Math.max(
    0,
    Math.min(
      f.maxSearches,
      daily,
      cfg.monthly - (s.months?.[month] || 0),
      balance ?? Infinity,
    ),
  );
  const queries = [],
    seen = new Set();
  const left = { ...allocation };
  for (const t of list) {
    if (target || queries.length >= cap) break;
    if (
      !t.enabled ||
      !left[t.language] ||
      (f.language && f.language !== t.language)
    )
      continue;
    const source = f.source || t.source,
      domains = domainsFor(s.settings, source);
    if (!domains.length) continue;
    const query = params(t, f, domains);
    const key = jobKey(query);
    if (seen.has(key) || s.reserved?.[key]) continue;
    seen.add(key);
    queries.push({ key, template: t._id, source, domains, params: query });
    left[t.language]--;
  }
  const monthly = Math.max(
    0,
    Math.floor(p.budget * 1e9) - (s.cost?.[month] || 0),
  );
  const budget = Math.min(monthly, Math.floor(f.maxCost * 1e9));
  const count = (stage, max, used) =>
    cfg.mode === "hybrid" &&
    p.mode === "hybrid" &&
    enabled(cfg, p, stage) &&
    budget >= liveCeiling(cfg, stage)
      ? Math.max(0, Math.min(max, p[stage + "Limit"] - (used?.[day] || 0)))
      : 0;
  const screening = target ? 0 : count("screening", 20, s.candidates);
  const advanced =
    target || screening
      ? count("advanced", target ? 1 : 5, s.advancedCalls)
      : 0;
  return {
    filters: f,
    queries,
    day,
    daily,
    balance,
    monthly,
    budget,
    screening,
    advanced,
    threshold: Math.max(75, p.threshold, cfg.threshold),
    target,
    version: s.version,
    enabled: cfg.enabled,
  };
}
