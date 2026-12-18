import { check, hash } from "./provider.js";
export const allocation = { tr: 3, en: 1, fa: 1, ar: 1, ru: 1, de: 0 };
export const regions =
  "Bahçeşehir|Esenyurt|Beylikdüzü|Başakşehir|Büyükçekmece|Avcılar|Akbatı|Küçükçekmece|Koza Mahallesi|Istanbul|Northern Cyprus".split(
    "|",
  );
export const markets = {
  Turkey: "tr",
  UAE: "ae",
  "Saudi Arabia": "sa",
  Qatar: "qa",
  Kuwait: "kw",
  Germany: "de",
  "United Kingdom": "gb",
  Russia: "ru",
};
export const sectors = [
  "Immigration consultancy",
  "Relocation agency",
  "Investment consultancy",
  "International real estate agency",
  "Property investment advisor",
  "Turkey relocation services",
];
export const sources = {
  Facebook: "facebook.com/groups/",
  Reddit: "reddit.com",
  Expat: "expat.com",
  Forum: "expatforum.com",
  Public: "",
};
const phrases = {
  tr: [
    "satılık daire arıyorum",
    "satılık ev arıyorum",
    "yatırımlık daire arıyorum",
    "daire almak istiyorum",
    "satılık daire aranıyor",
    "oturmak için daire arıyorum",
    "ev satın almak istiyorum",
    "bütçeme uygun daire arıyorum",
    "yatırım amaçlı ev arıyorum",
    "emlak danışmanı arıyorum",
    "güvenilir emlakçı arıyorum",
    "acil satılık daire arıyorum",
  ],
  en: [
    "looking for a real estate agent",
    "looking to buy an apartment",
    "planning to buy a house",
    "can anyone recommend a real estate agent",
    "looking for a reliable property agent",
    "looking to invest in property",
    "looking to buy property",
    "moving to Istanbul",
  ],
  fa: [
    "دنبال خرید آپارتمان",
    "قصد خرید خانه",
    "دنبال مشاور املاک",
    "خرید ملک برای سرمایه گذاری",
    "دنبال خرید خانه",
    "خرید ملک اقساطی",
  ],
  ar: [
    "أبحث عن شقة للشراء",
    "أريد شراء شقة",
    "أبحث عن وسيط عقاري",
    "أبحث عن عقار للاستثمار",
  ],
  ru: [
    "куплю квартиру",
    "ищу квартиру для покупки",
    "ищу риэлтора",
    "хочу купить недвижимость",
  ],
  de: [
    "suche Eigentumswohnung",
    "möchte eine Wohnung kaufen",
    "Immobilienmakler gesucht",
  ],
};
const places = {
  tr: [
    "Esenyurt",
    "Bahçeşehir",
    ...regions.slice(2, 10),
    "Istanbul",
    "Esenyurt",
  ],
  en: [
    "Istanbul",
    "Istanbul",
    "Istanbul",
    "Istanbul",
    "Turkey",
    "Istanbul",
    "North Cyprus",
    "Istanbul",
  ],
  fa: ["استانبول", "ترکیه", "استانبول", "استانبول", "بیلیکدوزو", "قبرس شمالی"],
  ar: ["إسطنبول", "تركيا", "إسطنبول", "تركيا"],
  ru: ["Стамбул", "Стамбул", "Стамбул", "Турция"],
};
export const seeds = Object.entries(phrases).flatMap(([language, list]) =>
  list.map((phrase, i) => ({
    _id: hash(language + phrase),
    language,
    phrase,
    location: places[language]?.[i] || "Istanbul",
    source: language === "tr" && i < 5 ? "Facebook" : "Public",
    range: 7,
    enabled: true,
    position: i,
  })),
);
export function validateQuery({
  phrase,
  language,
  source,
  location,
  range,
  enabled,
}) {
  for (const value of [phrase, location])
    check(
      typeof value === "string" &&
        value.trim() &&
        value.length <= 180 &&
        !/["\r\n:@<>]|\d{7}/.test(value),
    );
  check(
    typeof language === "string" &&
      typeof source === "string" &&
      Object.hasOwn(allocation, language) &&
      Object.hasOwn(sources, source) &&
      [1, 7, 30, 90].includes(range) &&
      typeof enabled === "boolean",
  );
  return {
    phrase: phrase.trim(),
    location: location.trim(),
    source,
    range,
    language,
    enabled,
  };
}
export function paramsFor(q, settings, page = 0) {
  check(Number.isInteger(page) && page >= 0 && page <= 4);
  if (q.partner) {
    check(
      settings.partners &&
        typeof q.country === "string" &&
        Object.hasOwn(markets, q.country) &&
        sectors.includes(q.sector),
      "Partner discovery disabled or invalid market",
    );
    return {
      engine: "google_maps",
      q: q.sector + " in " + q.country,
      hl: "en",
      gl: markets[q.country],
      start: page * 20,
    };
  }
  validateQuery(q);
  check(
    q.enabled && settings.sources.includes(q.source),
    "Query or source disabled",
  );
  const cyprus = /cyprus|قبرس|kıbrıs|кипр|قبرص|zypern/i.test(q.location);
  const site = sources[q.source];
  const target =
    q.phrase === "moving to Istanbul" && q.location === "Istanbul"
      ? "buying a property"
      : q.location;
  const scope = site
    ? "site:" + site
    : permittedDomains(settings)
        .map((d) => "site:" + d)
        .join(" OR ");
  check(scope, "No permitted public domains");
  return {
    engine: "google",
    hl: q.language,
    gl: cyprus ? "cy" : "tr",
    google_domain: cyprus ? "google.com.cy" : "google.com.tr",
    q:
      (site ? scope : "(" + scope + ")") +
      ' "' +
      q.phrase +
      '" "' +
      target +
      '"',
    tbs: "qdr:" + { 1: "d", 7: "w", 30: "m", 90: "m3" }[q.range],
    start: page * 10,
  };
}
export function permittedDomains(settings) {
  return settings.domains.filter(
    (d) =>
      !/(^|\.)(instagram\.com|instagr\.am|ig\.me|telegram\.(org|me|dog|com)|t\.me|telegra\.ph)$/i.test(
        d,
      ) &&
      Object.entries(sources).every(([source, path]) => {
        const domain = path.split("/")[0];
        return (
          !domain ||
          settings.sources.includes(source) ||
          !(d === domain || d.endsWith("." + domain))
        );
      }),
  );
}
export function dailyPlan(queries, settings, day) {
  return Object.entries(settings.allocation).flatMap(([language, n]) => {
    const group = queries.filter(
      (q) =>
        q.enabled &&
        settings.sources.includes(q.source) &&
        q.language === language &&
        (q.source !== "Public" || permittedDomains(settings).length),
    );
    return Array.from(
      { length: Math.min(n, group.length) },
      (_, i) => group[(day * n + i) % group.length],
    );
  });
}
