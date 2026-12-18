import { normalize, safeUrl } from "./analysis.js";

const languages = ["en", "tr", "ru", "fa", "ar"];
const text = (...values) =>
  values.find((v) => typeof v === "string" && v.trim())?.trim() || null;
const list = (v) => (Array.isArray(v) ? v : []);
const unique = (values) => [...new Set(values.filter(Boolean))];
function number(value) {
  if (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim()))
    value = Number(value);
  return Number.isFinite(value) && value >= 0 ? value : null;
}
const positive = (v) => number(v) || null;
function currency(value) {
  const code = text(value)?.toUpperCase();
  return code === "TL" ? "TRY" : /^[A-Z]{3}$/.test(code || "") ? code : null;
}

export function canonical(s) {
  const key = normalize(s).replace(
    / (?:mahallesi|mahalle|mah|mh|ilcesi|district)$/,
    "",
  );
  const aliases = {
    "turkey tr": "turkey",
    turkiye: "turkey",
    "turkiye tr": "turkey",
    "north cyprus": "northern cyprus",
    flat: "apartment",
    "studio apartment": "apartment",
    studio: "apartment",
    rezidans: "residence",
    "commercial property": "commercial",
    "commercial real estate": "commercial",
    квартира: "apartment",
    آپارتمان: "apartment",
    شقة: "apartment",
    استانبول: "istanbul",
    اسطنبول: "istanbul",
    стамбул: "istanbul",
    эсеньюрт: "esenyurt",
    اسنیورت: "esenyurt",
    "بیلیک دوزو": "beylikduzu",
    бейликдюзю: "beylikduzu",
    "باهچه شهیر": "bahcesehir",
    daire: "apartment",
    ofis: "office",
    ticari: "commercial",
    arsa: "land",
    plot: "land",
    "investment project": "project",
    "local project": "project",
    "international project": "project",
    "ready to move": "ready",
    completed: "ready",
    tamamlandi: "ready",
    "off plan": "offplan",
    "under construction": "offplan",
    "devam ediyor": "offplan",
  };
  return Object.hasOwn(aliases, key) ? aliases[key] : key;
}

function titlesFor(p, project, offer) {
  const sources = project
    ? ["projectName", "title", "name"]
    : ["title", "name", "projectName"];
  const titles = {};
  for (const lang of languages) {
    const translated = text(
      ...sources.flatMap((key) => [
        p[key]?.[lang],
        p[key + "_" + lang],
        p.translations?.[lang]?.[key],
      ]),
    );
    if (translated) titles[lang] = translated;
  }
  const title = text(
    ...sources.map((key) => p[key]),
    ...Object.values(titles),
    offer?.title,
  );
  return { title, titles };
}

const districts = new Set(
  "esenyurt beylikduzu basaksehir buyukcekmece avcilar kucukcekmece uskudar kadikoy sisli besiktas bakirkoy fatih".split(
    " ",
  ),
);
export function geography(a) {
  let { city, district, neighborhood } = a;
  if (
    districts.has(canonical(city)) &&
    (!district || canonical(district) === "istanbul")
  ) {
    district = city;
    city = "İstanbul";
  }
  if (
    canonical(district) === "istanbul" &&
    (!city || canonical(city) === "istanbul")
  ) {
    city = "İstanbul";
    district = null;
  }
  if (
    ["koza", "akbati", "bahcesehir"].includes(canonical(district)) &&
    !neighborhood
  ) {
    neighborhood = district;
    district = null;
  }
  return { ...a, city, district, neighborhood };
}
function locationFor(p) {
  const a = p.addressDetails || {};
  const country = text(a.country, p.country);
  const city = text(a.city, p.city);
  // The editor uses "address" for the district. Older listings may append a neighborhood.
  const address = text(p.address);
  const parts =
    address
      ?.split(/[,/]/)
      .map((s) => s.trim())
      .filter(Boolean) || [];
  const direct = text(a.district, p.district, p.ilce);
  const neighborhood = text(
    a.neighborhood,
    p.neighborhood,
    p.mahalle,
    parts.find((s) => /\b(?:mh|mah|mahallesi)\.?$/i.test(s)),
  );
  const candidate = parts.find(
    (v) => v !== neighborhood && canonical(v) !== canonical(city),
  );
  const district =
    direct ||
    (candidate &&
    candidate !== neighborhood &&
    !candidate.includes(":") &&
    !/\d|\b(?:street|road|sokak|caddesi|sk|cd)\b/.test(normalize(candidate)) &&
    normalize(candidate) !== normalize(city)
      ? candidate
      : null);
  return {
    country: canonical(country) === "turkey" ? "Turkey" : country,
    city: normalize(city) === "istanbul" ? "İstanbul" : city,
    district,
    neighborhood,
    districtFromAddress: Boolean(district && !direct),
  };
}

// A unit code, marketing label or bedroom count is not a Turkish room layout.
export function layout(value) {
  const s = text(value)
    ?.replace(/[۰-۹٠-٩]/g, (c) => String(c.charCodeAt(0) % 16))
    .replace(/＋/g, "+")
    .replace(/^(?:daire|квартира|شقة|آپارتمان|layout)\s*/iu, "");
  if (!s) return positive(value)?.toString() || null;
  const match = s.match(/^(\d+(?:[.,]\d+)?)\s*\+\s*(\d+)(?![\d.,+])/);
  if (match) return match[1].replace(",", ".") + "+" + match[2];
  if (
    /^(?:studio(?: apartment)?|studyo|студия|استوديو|استودیو)$/.test(
      normalize(s),
    )
  )
    return "1+0";
  const explicit = normalize(s).match(
    /^(\d+) (?:bedrooms?|oda|спальни|спальня|خواب|غرف) (?:and |ve |и |و )?(\d+) (?:living rooms?|salon|гостиная|پذیرایی|صالة)$/u,
  );
  if (explicit) return explicit[1] + "+" + explicit[2];
  return positive(s)?.toString() || null;
}

function optionFor(unit, source, fallback) {
  const plan = source === "Floor plan";
  const key = plan ? "fiyat" : "price";
  const prices = {};
  for (const code of ["USD", "EUR", "GBP", "TRY"]) {
    const amount = positive(unit[key + code]);
    if (amount) prices[code] = amount;
  }
  const code = currency(text(unit.currency, fallback));
  if (code && positive(unit[key])) prices[code] ??= positive(unit[key]);
  const label = text(plan ? unit.tip : unit.roomType);
  const kind = canonical(label);
  const type = ["office", "villa", "apartment", "commercial", "land"].includes(
    kind,
  )
    ? kind
    : null;
  return {
    source,
    label,
    type,
    prices,
    rooms: layout(label),
    area: positive(plan ? unit.metrekare : unit.areaM2),
  };
}

function publication(value) {
  if (value == null) return "Public by default";
  if (value === true || text(value)?.toLowerCase() === "true")
    return "Published";
  if (value === false || text(value)?.toLowerCase() === "false") return "Draft";
  return "Unknown";
}

function availabilityFor(p, check, now) {
  // Legacy checks use the TTL field. New checks retain expiry for the admin filter.
  const expires = check?.validUntil ?? check?.expires ?? null;
  const current =
    expires instanceof Date &&
    expires > now &&
    check.checkedAt instanceof Date &&
    check.checkedAt <= now &&
    p.updatedAt instanceof Date &&
    check.checkedAt >= p.updatedAt;
  const blocked = p.available === false || p.sold === true;
  const availability = blocked
    ? "Unavailable"
    : !check
      ? "Awaiting confirmation"
      : current
        ? "Available"
        : "Expired";
  return {
    availability,
    expires,
    available: availability === "Available",
    canConfirm: !blocked && p.updatedAt instanceof Date && p.updatedAt <= now,
  };
}

function qualityFor(row) {
  const required = [
    "id",
    "title",
    "country",
    "city",
    "district",
    "type",
    "transaction",
    "price",
    "currency",
    "image",
    "url",
  ];
  if (!["land", "commercial", "office"].includes(row.type))
    required.push("rooms");
  const missingFields = required.filter((key) => row[key] == null);
  if (row.areaMin == null) missingFields.push("area");
  if (row.publication === "Unknown") missingFields.push("publication");
  return {
    missingFields,
    quality: missingFields.length ? "Missing information" : "Complete",
    missingPrice: row.price == null,
  };
}

export function inventoryRow(p, confirmation, now = new Date()) {
  const id = text(p._id?.toString(), p.id?.toString());
  const kind = canonical(p.propertyType);
  const project = kind === "project" || kind === "special offer";
  const transaction =
    project || kind === "sale" ? "sale" : kind === "rent" ? "rent" : null;
  const info = p.projeHakkinda || {};
  const offers = (
    list(info.specialOffers).length ? info.specialOffers : [info.specialOffer]
  ).filter((o) => o && o.enabled !== false);
  const code = currency(p.currency);
  const options = [
    ...(project && positive(p.startingPrice)
      ? [
          optionFor(
            {
              price: p.startingPrice,
              currency: p.startingCurrency,
            },
            "Starting price",
            code,
          ),
        ]
      : []),
    ...list(p.dairePlanlari)
      .filter(Boolean)
      .map((d) => optionFor(d, "Floor plan", code)),
    ...offers.map((o) => optionFor(o, "Special offer", code)),
  ].filter((o) => o.label || o.area || Object.keys(o.prices).length);
  const directRooms = layout(p.rooms);
  const layouts = unique([
    directRooms,
    ...list(p.rooms).map(layout),
    ...options.map((o) => o.rooms),
  ]);
  const area =
    positive(p.area?.net) || positive(p.area?.gross) || positive(p.area);
  const sizes = unique([area, ...options.map((o) => o.area)]);
  const status = publication(p.published);
  const availability = availabilityFor(p, confirmation, now);
  const verified = availability.available ? confirmation : null;
  const category = canonical(p.category) || null;
  const type =
    canonical(verified?.type) || category || (project ? "project" : null);
  const images = list(p.images);
  const image =
    (project ? [...images, p.image] : [p.image, ...images])
      .map((v) => safeUrl(text(v, v?.url)))
      .find(Boolean) || null;
  const row = {
    id,
    ...titlesFor(p, project, offers[0]),
    ...geography(locationFor(p)),
    image,
    url: id
      ? (project ? "/projects/" : "/listing/") + encodeURIComponent(id)
      : null,
    category,
    type,
    project,
    transaction,
    price: positive(p.price),
    currency: code,
    rooms: layouts.length ? layouts.join(", ") : null,
    directRooms,
    bedrooms: positive(p.facilities?.bedrooms),
    listingArea: area,
    area: area ?? (sizes.length === 1 ? sizes[0] : null),
    areaMin: sizes.length ? Math.min(...sizes) : null,
    areaMax: sizes.length ? Math.max(...sizes) : null,
    buildingAge: number(p.buildingAge),
    options,
    paymentTerms: text(verified?.paymentTerms, p.kampanya),
    deliveryStatus: text(p.listingStatus, p.projectStatus),
    publication: status,
    published: ["Published", "Public by default"].includes(status),
    ...availability,
  };
  return { ...row, ...qualityFor(row) };
}

// Use the native Residency schema, keeping owner and consultant data out of discovery.
const fields = [
  "title",
  "projectName",
  "name",
  "image",
  "images",
  "price",
  "currency",
  "startingPrice",
  "startingCurrency",
  "country",
  "addressDetails",
  "city",
  "address",
  "district",
  "ilce",
  "neighborhood",
  "mahalle",
  "rooms",
  "facilities.bedrooms",
  "area",
  "buildingAge",
  "category",
  "kampanya",
  "listingStatus",
  "projectStatus",
  "published",
  "propertyType",
  "updatedAt",
  "sold",
  "available",
  "dairePlanlari",
  "projeHakkinda.specialOffer",
  "projeHakkinda.specialOffers",
  ...languages.flatMap((lang) => [
    "title_" + lang,
    "projectName_" + lang,
    "name_" + lang,
    "translations." + lang,
  ]),
];
const projection = Object.fromEntries(fields.map((k) => [k, 1]));

export async function inventory(c) {
  const [rows, checks] = await Promise.all([
    c.db.collection("Residency").find({}, { projection }).toArray(),
    c.inventory.find().toArray(),
  ]);
  const byId = new Map(checks.map((r) => [String(r._id), r]));
  const now = new Date();
  return rows.map((p) => inventoryRow(p, byId.get(String(p._id)), now));
}
