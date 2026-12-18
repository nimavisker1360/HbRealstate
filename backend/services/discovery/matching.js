import { evaluate } from "./analysis.js";
import { DAY, hash } from "./provider.js";
import { canonical, layout, geography } from "./inventory.js";

export { inventory, inventoryRow } from "./inventory.js";

function compatibleType(request, type, project) {
  if (!request) return true;
  const wanted = canonical(request);
  if (wanted === "project") return project;
  if (wanted === "commercial") return ["commercial", "office"].includes(type);
  if (wanted === "residential")
    return ["apartment", "villa", "house", "residential"].includes(type);
  return wanted === type;
}

// Never combine a project's advertised price with another unit's rooms or area.
function pricedUnit(p, a) {
  const currency = a.currency?.trim().toUpperCase().replace(/^TL$/, "TRY");
  const units = a.units ?? 1;
  if (
    !Number.isSafeInteger(units) ||
    units < 1 ||
    units > 100 ||
    (a.combinedBudget && !a.units)
  )
    return null;
  if (
    units > 1 &&
    a.combinedBudget == null &&
    (a.budgetMin != null || a.budgetMax != null)
  )
    return null;
  const choices = [
    {
      source: "Listing",
      rooms: p.directRooms,
      area: p.listingArea,
      prices: p.currency && p.price ? { [p.currency]: p.price } : {},
    },
    ...p.options,
  ];
  for (const unit of choices) {
    const type = unit.type || p.type;
    if (!compatibleType(a.propertyType, type, p.project)) continue;
    const rooms =
      a.rooms ||
      (canonical(a.propertyType) === "apartment" &&
      /^studio/i.test(a.propertyType)
        ? "1+0"
        : null);
    if (
      rooms &&
      (!unit.rooms || !layout(rooms) || layout(rooms) !== layout(unit.rooms))
    )
      continue;
    if (a.minArea && !(unit.area >= a.minArea)) continue;
    const code = currency || Object.keys(unit.prices)[0];
    const amount = unit.prices[code];
    const total = amount * (a.combinedBudget ? units : 1);
    if (
      !(amount > 0) ||
      total < (a.budgetMin ?? 0) ||
      total > (a.budgetMax ?? Infinity)
    )
      continue;
    return {
      price: amount,
      units,
      totalPrice: amount * units,
      currency: code,
      type,
      rooms: unit.rooms,
      area: unit.area,
      priceSource: unit.source,
      unitLabel: unit.label,
    };
  }
  return null;
}

// The model may rank only server-matched units. Changed or expired listings lose the ranking.
export const optionKey = (p) =>
  hash(
    JSON.stringify([
      p.id,
      p.price,
      p.currency,
      p.area,
      p.rooms,
      p.type,
      p.expires,
    ]),
  );
export function matches(o, properties, internal = false) {
  if (!evaluate(o).qualified) return [];
  const a = geography({ ...o.analysis, ...o.requirements });
  if ((a.units > 1 || (a.combinedBudget && !a.units)) && !internal) return [];
  const districts = o.requirements?.district
    ? [o.requirements.district]
    : a.preferredDistricts?.length
      ? a.preferredDistricts
      : a.district
        ? [a.district]
        : [];
  const budget = a.budgetMin != null || a.budgetMax != null;
  const attributes = [
    "country",
    "city",
    "neighborhood",
    "paymentTerms",
    "deliveryStatus",
  ];
  if (
    (budget && !a.currency?.trim()) ||
    !(
      budget ||
      a.rooms ||
      a.propertyType ||
      a.minArea ||
      a.city ||
      districts.length ||
      a.neighborhood ||
      a.country
    )
  )
    return [];
  return properties
    .flatMap((p) => {
      if (
        (!p.available && (!internal || p.availability === "Unavailable")) ||
        !p.published ||
        p.transaction !== "sale" ||
        !p.id ||
        !p.title
      )
        return [];
      const reasons = ["Sale"];
      if (p.available) reasons.push("Availability checked");
      if (districts.length) {
        if (
          !p.district ||
          !districts.some((d) => canonical(d) === canonical(p.district))
        )
          return [];
        reasons.push("district");
      }
      for (const key of attributes) {
        if (!a[key]) continue;
        if (!p[key] || canonical(p[key]) !== canonical(a[key])) return [];
        reasons.push(key);
      }
      const unit = pricedUnit(p, a);
      if (!unit) return [];
      if (budget) reasons.push("Price in " + unit.currency);
      for (const key of ["propertyType", "rooms", "minArea"])
        if (a[key]) reasons.push(key);
      const missing = [];
      if (!p.available) missing.push("Availability");
      if (unit.units > 1 || (a.combinedBudget && !a.units))
        missing.push("Quantity");
      const match = {
        ...p,
        ...unit,
        reasons,
        missing,
        internalOnly: !!missing.length,
        percentage: Math.round(
          (100 * reasons.length) / (reasons.length + missing.length),
        ),
      };
      const index = o.rankingKeys?.indexOf(optionKey(match)) ?? -1;
      return [{ ...match, astraRank: index < 0 ? null : index + 1 }];
    })
    .sort(
      (a, b) =>
        b.percentage - a.percentage ||
        (a.astraRank ?? Infinity) - (b.astraRank ?? Infinity),
    )
    .slice(0, 5);
}

export async function confirmAvailability(
  c,
  id,
  actor,
  available,
  type,
  paymentTerms,
) {
  if (!available) return c.inventory.deleteOne({ _id: id });
  const checkedAt = new Date();
  await c.inventory.replaceOne(
    { _id: id },
    {
      _id: id,
      actor,
      checkedAt,
      validUntil: new Date(+checkedAt + DAY),
      type,
      paymentTerms,
    },
    { upsert: true },
  );
}
