import { check, DAY, hash } from "./provider.js";
import { sources, permittedDomains } from "./templates.js";
import { isIP } from "node:net";

export const normalize = (s) =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replaceAll("ı", "i")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export const plain = (s) =>
  String(s ?? "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>|&(?:nbsp|lt|gt|quot|amp|#\d+);/gi, " ")
    .replace(/(?:^|\s)@[\p{L}\p{N}_.-]+/gu, " ");
export const sanitize = (s, n = 600) =>
  plain(s)
    .replace(
      /(?:https?:\/\/|www\.|wa\.me\/|t\.me\/)\S+|[^\s@]*@\S+|(?:\+?\p{Nd}[\s().\-\/]*){7,}/giu,
      (match, index, full) => {
        // Preserve a long numerical budget only when explicitly attached to currency.
        const left = full.slice(Math.max(0, index - 8), index);
        const right = full.slice(
          index + match.length,
          index + match.length + 8,
        );
        return /^\d{7,9}\s*$/.test(match) &&
          (/(?:[$€₺£]|USD|EUR|TRY|GBP|TL)\s*$/i.test(left) ||
            /^\s*(?:[$€₺£]|USD|EUR|TRY|GBP|TL)/i.test(right))
          ? match
          : " ";
      },
    )
    .replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, n);

export function safeUrl(value) {
  try {
    const u = new URL(value);
    if (
      !["https:", "http:"].includes(u.protocol) ||
      u.username ||
      u.password ||
      u.port ||
      isIP(u.hostname) ||
      /(^|\.)(instagram\.com|instagr\.am|ig\.me|telegram\.(org|me|dog|com)|t\.me|telegra\.ph)$/i.test(
        u.hostname,
      ) ||
      !/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname) ||
      /\.(local|internal|localhost)$/.test(u.hostname) ||
      u.href.length > 1500
    )
      return null;
    u.hash = "";
    for (const k of [...u.searchParams.keys()])
      if (
        ![
          "id",
          "p",
          "v",
          "t",
          "story_fbid",
          "multi_permalinks",
          "post",
          "topic",
          "thread",
          "f",
        ].includes(k)
      )
        u.searchParams.delete(k);
    u.searchParams.sort();
    return u.href.replace(/\/$/, "");
  } catch {
    return null;
  }
}
export function candidate(row, q, settings) {
  if (
    !row ||
    !Object.hasOwn(sources, q.source) ||
    !settings.sources.includes(q.source)
  )
    return;
  const url = safeUrl(row.link);
  if (!url) return;
  const u = new URL(url),
    host = u.hostname.replace(/^(www|m|mobile)\./, "");
  const domains =
    q.source === "Public"
      ? permittedDomains(settings)
      : [sources[q.source].split("/")[0]];
  if (!domains.some((d) => host === d || host.endsWith("." + d))) return;
  let post,
    source = host;
  if (/(^|\.)facebook\.com$/.test(host)) {
    post =
      u.pathname.match(/^\/groups\/[^/]+\/(?:posts|permalink)\/(\d+)/)?.[1] ||
      (/^\/groups\//.test(u.pathname) &&
        u.searchParams.get("multi_permalinks"));
    if (!post || !/^\d+$/.test(post)) return;
    source = "Facebook";
  } else if (/(^|\.)reddit\.com$/.test(host)) {
    post = u.pathname.match(/\/comments\/([a-z0-9]+)/i)?.[1];
    if (!post) return;
    source = "Reddit";
  }
  if (
    Object.keys(sources).includes(source) &&
    !settings.sources.includes(source)
  )
    return;
  if (
    /private group|özel grup|closed group|группа закрыта|закрытая группа|группа частная|گروه خصوصی|مجموعة خاصة|members only|login required|gizli grup|kapalı grup/i.test(
      [row.title, row.snippet].join(" "),
    )
  )
    return;
  const title = sanitize(row.title, 180),
    description = sanitize(row.snippet);
  if (!title && !description) return;
  const text = normalize(title + " " + description);
  return {
    _id: hash(
      post
        ? source + ":" + post
        : host + u.pathname.replace(/\/$/, "") + u.search,
    ),
    url,
    title,
    description,
    source,
    language: q.language,
    dateHint: sanitize(row.date, 40),
    fingerprint: hash(text),
    status: "Pending",
    createdAt: new Date(),
    block: filter(text),
  };
}
export function similar(a, b) {
  if (a.fingerprint === b.fingerprint) return true;
  const tokens = (x) =>
    new Set(normalize(x.title + " " + x.description).split(" "));
  const x = tokens(a),
    y = tokens(b);
  return (
    x.size >= 8 &&
    [...x].filter((v) => y.has(v)).length / Math.max(x.size, y.size) >= 0.82
  );
}
export function filter(text) {
  const t = normalize(text);
  if (
    /owners? only|no (agents|brokers)|direct from (the )?owner|sahibinden|emlakci.*istemiyorum|aracisiz|بدون واسطه|فقط مالک|من المالك|بدون وسيط|без посредников|от собственника|ohne makler/.test(
      t,
    )
  )
    return "OWNER_ONLY";
  if (
    /arabami satiyorum|satilik (araba|arac|motor)|car for sale|selling my car|pet for sale|yavru kedi|puppies for sale|satilik telefon|продам авто|فروش خودرو|سيارة للبيع|auto zu verkaufen|dating site/.test(
      t,
    )
  )
    return "UNRELATED";
  if (
    /we are hiring|job vacancy|now hiring|eleman araniyor|personel araniyor|استخدام کارمند|مطلوب موظف|вакансия|wir stellen ein/.test(
      t,
    )
  )
    return "UNRELATED";
  // A first-person buyer claim can still be a broker sourcing for a client.
  // Require both signals to avoid rejecting a buyer seeking a consultant.
  if (
    /my client|musterim|مشتری ام|عندي عميل|для клиента|mein kunde/.test(t) &&
    /split (?:the )?commission|komisyonu .*paylas|کمیسیون را نصف|نتقاسم العمولة|комиссию делим|teilen .*provision/.test(
      t,
    )
  )
    return "REAL_ESTATE_AGENT";
  if (/دنبال مشاور املاک|به دنبال مشاور/.test(t)) return null;
  if (
    /our agency offers|i am a real estate agent|emlak ofisimiz|contact our agents|our latest listings|^مشاور املاک هستم|نحن وكالة عقارية|наше агентство|unser maklerburo|guaranteed returns.*(?:call|dm|contact)/.test(
      t,
    )
  )
    return "REAL_ESTATE_AGENT";
  if (
    /dairemi satiyorum|evimi satiyorum|selling my (house|apartment)|продам квартиру|خانه ام را می فروشم|ابيع شقتي|verkaufe meine wohnung/.test(
      t,
    )
  )
    return "PROPERTY_SELLER";
  // Generic words like "for sale" also occur in real buyer requests.
  if (
    /looking (?:for|to)|want to buy|need (?:an? )?|ariyorum|almak istiyorum|ابحث|اريد|دنبال|خرید|ищу|куплю|suche|kaufen/.test(
      t,
    )
  )
    return null;
  if (
    /roommate wanted|room for rent|rent a room|ev arkadasi araniyor|kiralik oda|همخانه|сдам комнату|zimmer zu vermieten/.test(
      t,
    )
  )
    return "RENTAL_REQUEST";
  if (
    /property for sale|apartments? for sale|house for sale|شقة للبيع|اپارتمان فروشی|wohnung zu verkaufen/.test(
      t,
    )
  )
    return "PROPERTY_SELLER";
  return null;
}
export const buyers = [
  "DIRECT_BUYER",
  "INVESTOR",
  "AGENT_REQUEST",
  "RELOCATION_BUYER",
  "POSSIBLE_BUYER",
  "COMMERCIAL_BUYER",
  "LAND_BUYER",
];
const classes = [
  ...buyers,
  "OWNER_ONLY",
  "REAL_ESTATE_AGENT",
  "PROPERTY_SELLER",
  "RENTAL_REQUEST",
  "DUPLICATE",
  "SPAM",
  "UNRELATED",
  "INSUFFICIENT_INFORMATION",
];
const fields = {
  string:
    "country city district propertyType currency rooms timeline purpose paymentTerms deliveryStatus",
  number: "budgetMin budgetMax minArea",
  boolean: "purchaseIntent agentRequested ownerOnly advertisement duplicated",
};
const properties = {
  classification: { type: "string", enum: classes },
  confidence: { type: "integer", minimum: 0, maximum: 100 },
  reason: { type: "string" },
  requiresVerification: { type: "boolean", enum: [true] },
};
for (const [type, keys] of Object.entries(fields))
  for (const key of keys.split(" ")) properties[key] = { type: [type, "null"] };
export const schema = {
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
};
export function validateAnalysis(a) {
  check(a && Object.keys(a).length === schema.required.length);
  for (const [key, rule] of Object.entries(properties)) {
    const v = a[key];
    check(
      rule.enum
        ? rule.enum.includes(v)
        : key === "confidence"
          ? Number.isInteger(v) && v >= 0 && v <= 100
          : v === null
            ? Array.isArray(rule.type)
            : rule.type.includes(typeof v) && typeof v !== "object",
    );
    if (typeof v === "number") check(Number.isFinite(v) && v >= 0);
    if (typeof v === "string")
      a[key] = sanitize(v, key === "reason" ? 360 : 90);
  }
  check(!a.currency || /^[A-Z]{3}$/.test(a.currency));
  check(
    a.budgetMin == null || a.budgetMax == null || a.budgetMin <= a.budgetMax,
  );
  return a;
}
export const weights = {
  purchase: 25,
  agent: 20,
  location: 15,
  budget: 15,
  timeline: 10,
  requirements: 10,
  recent: 5,
};
export function evaluate(o, rules = weights) {
  const a = { ...o.analysis, ...o.requirements };
  const classification =
    o.block ||
    (a.ownerOnly
      ? "OWNER_ONLY"
      : a.duplicated
        ? "DUPLICATE"
        : a.advertisement && buyers.includes(a.classification)
          ? "PROPERTY_SELLER"
          : a.classification) ||
    "Unclassified";
  const excluded =
    !["Unclassified", "INSUFFICIENT_INFORMATION", "UNCERTAIN"].includes(
      classification,
    ) && !buyers.includes(classification);
  const qualified =
    !excluded &&
    !["Duplicate", "Rejected"].includes(o.status) &&
    (!o.possibleDuplicate || o.status === "Verified") &&
    (o.status === "Verified" || buyers.includes(classification));
  const age = Date.now() - new Date(o.publishedAt || 0).getTime();
  const signals = {
    purchase: a.purchaseIntent,
    agent: a.agentRequested,
    location: a.city || a.district,
    budget: a.budgetMin != null || a.budgetMax != null,
    timeline: a.timeline,
    requirements: a.rooms || a.minArea || a.propertyType,
    recent: age >= 0 && age <= 30 * DAY,
  };
  const reasons = Object.keys(signals)
    .filter((k) => signals[k])
    .map((k) => k + " +" + rules[k]);
  const score = Math.min(
    100,
    Object.keys(signals).reduce((s, k) => s + (signals[k] ? rules[k] : 0), 0),
  );
  return {
    classification,
    qualified,
    excluded,
    reasons,
    score,
    priority:
      score >= 80
        ? "High Priority"
        : score >= 60
          ? "Medium Priority"
          : score >= 40
            ? "Needs Review"
            : "Low Priority",
  };
}
