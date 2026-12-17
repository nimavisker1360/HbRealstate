import { evaluate } from "./analysis.js";
import { DAY, hash } from "./provider.js";
import { canonical, layout } from "./inventory.js";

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
  const currency = a.currency?.trim().toUpperCase();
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
    if (a.rooms && (!unit.rooms || layout(a.rooms) !== unit.rooms)) continue;
    if (a.minArea && !(unit.area >= a.minArea)) continue;
    const code = currency || Object.keys(unit.prices)[0];
    const amount = unit.prices[code];
    if (
      !(amount > 0) ||
      amount < (a.budgetMin ?? 0) ||
      amount > (a.budgetMax ?? Infinity)
    )
      continue;
    return {
      price: amount,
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
export function matches(o, properties) {
  if (!evaluate(o).qualified) return [];
  const a = { ...o.analysis, ...o.requirements };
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
        !p.available ||
        !p.published ||
        p.transaction !== "sale" ||
        !p.id ||
        !p.title
      )
        return [];
      const reasons = ["Sale", "Availability checked"];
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
      const match = { ...p, ...unit, reasons, missing: [], percentage: 100 };
      const index = o.rankingKeys?.indexOf(optionKey(match)) ?? -1;
      return [{ ...match, astraRank: index < 0 ? null : index + 1 }];
    })
    .sort((a, b) => (a.astraRank ?? Infinity) - (b.astraRank ?? Infinity))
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
