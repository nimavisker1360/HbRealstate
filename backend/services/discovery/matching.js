import { normalize, safeUrl, evaluate } from "./analysis.js";
import { DAY } from "./provider.js";

const sale = ["sale", "local-project", "international-project"];
function canonical(s) {
  const n = normalize(s);
  return (
    {
      "turkey tr": "turkey",
      turkiye: "turkey",
      "north cyprus": "northern cyprus",
      flat: "apartment",
      daire: "apartment",
      "ready to move": "ready",
      "off plan": "offplan",
    }[n] || n
  );
}
export function inventoryRow(p, confirmation, now = new Date()) {
  const expires = confirmation?.expires;
  const available = Boolean(
    expires > now &&
      confirmation.checkedAt >= p.updatedAt &&
      p.published === true &&
      sale.includes(p.propertyType) &&
      p.available !== false &&
      p.sold !== true,
  );
  return {
    id: String(p._id),
    title: p.title,
    image: safeUrl(p.image || p.images?.[0]),
    price: p.price,
    currency: p.currency,
    country: p.country,
    city: p.addressDetails?.city || p.city,
    district: p.addressDetails?.district,
    rooms: p.rooms,
    area: p.area?.net || p.area?.gross,
    type: confirmation?.type || p.category,
    paymentTerms: confirmation?.paymentTerms || p.kampanya,
    deliveryStatus: p.listingStatus || p.projectStatus,
    transaction: p.propertyType,
    available,
    expires: available ? expires : null,
  };
}
export async function inventory(c) {
  const [rows, checks] = await Promise.all([
    c.db
      .collection("Residency")
      .find(
        { published: true, propertyType: { $in: sale } },
        {
          projection: {
            title: 1,
            image: 1,
            images: 1,
            price: 1,
            currency: 1,
            country: 1,
            addressDetails: 1,
            city: 1,
            rooms: 1,
            area: 1,
            category: 1,
            kampanya: 1,
            listingStatus: 1,
            projectStatus: 1,
            published: 1,
            propertyType: 1,
            updatedAt: 1,
            sold: 1,
            available: 1,
          },
        },
      )
      .toArray(),
    c.inventory.find().toArray(),
  ]);
  const byId = new Map(checks.map((r) => [r._id, r]));
  return rows.map((p) => inventoryRow(p, byId.get(String(p._id))));
}
export function matches(o, properties) {
  if (!evaluate(o).qualified) return [];
  const a = { ...o.analysis, ...o.requirements };
  const budget = a.budgetMin != null || a.budgetMax != null;
  if (
    (budget && !a.currency) ||
    !(
      a.city ||
      a.district ||
      a.country ||
      budget ||
      a.rooms ||
      a.propertyType ||
      a.minArea
    )
  )
    return [];
  return properties
    .flatMap((p) => {
      if (
        !p.available ||
        !sale.includes(p.transaction) ||
        !p.currency ||
        !(p.price > 0)
      )
        return [];
      if (a.currency && a.currency !== p.currency) return [];
      if (
        budget &&
        (p.price < (a.budgetMin ?? 0) || p.price > (a.budgetMax ?? Infinity))
      )
        return [];
      const reasons = ["Sale", "Availability checked"],
        missing = [];
      if (budget) reasons.push("Price in " + p.currency);
      for (const [key, field] of Object.entries({
        country: "country",
        city: "city",
        district: "district",
        rooms: "rooms",
        propertyType: "type",
        paymentTerms: "paymentTerms",
        deliveryStatus: "deliveryStatus",
        minArea: "area",
      })) {
        if (!a[key]) continue;
        const value = p[field];
        if (
          !value ||
          (field === "type" &&
            value === "residential" &&
            canonical(a[key]) !== "residential")
        ) {
          missing.push(key);
          continue;
        }
        if (
          field === "area"
            ? !(Number(value) >= a.minArea)
            : canonical(value) !== canonical(a[key])
        )
          return [];
        reasons.push(key);
      }
      if (reasons.length === 2) return [];
      return [
        {
          ...p,
          reasons,
          missing,
          percentage: Math.round(
            (100 * reasons.length) / (reasons.length + missing.length),
          ),
        },
      ];
    })
    .sort((a, b) => b.percentage - a.percentage)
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
      expires: new Date(+checkedAt + DAY),
      type,
      paymentTerms,
    },
    { upsert: true },
  );
}
