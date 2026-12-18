import { ObjectId } from "mongodb";
import { check, hash } from "./provider.js";
import { sanitize, evaluate } from "./analysis.js";
import { current } from "./store.js";
export async function review(c, id, body, actor) {
  const o = await c.results.findOne({ _id: id });
  check(o, "Unknown result", 404);
  const { action } = body;
  if (action === "delete") {
    await c.reviews.deleteMany({ result: id });
    await c.results.deleteOne({ _id: id });
    return;
  }
  check(!o.crmId, "Already converted", 409);
  const patch = {};
  const event = { createdAt: new Date(), actor, action, result: id };
  const assessment = evaluate(o, (await current(c)).settings.weights);
  switch (action) {
    case "requirements": {
      const fields = {};
      for (const k of [
        "country",
        "city",
        "district",
        "neighborhood",
        "propertyType",
        "rooms",
        "currency",
        "paymentTerms",
        "deliveryStatus",
        "timeline",
      ]) {
        const v = body.requirements?.[k];
        if (!v) continue;
        check(typeof v === "string" && v.length <= 90);
        fields[k] = sanitize(v, 90);
      }
      if (fields.currency) {
        fields.currency = fields.currency.toUpperCase();
        check(
          /^[A-Z]{3}$/.test(fields.currency),
          "Use a three-letter currency code",
        );
      }
      for (const k of ["budgetMin", "budgetMax", "minArea"]) {
        const v = body.requirements?.[k];
        if (v == null || v === "") continue;
        check(
          ["number", "string"].includes(typeof v) &&
            Number.isFinite(+v) &&
            +v > 0,
          "Enter positive numbers without separators",
        );
        fields[k] = +v;
      }
      const a = { ...o.analysis, ...fields };
      check(
        a.budgetMin == null ||
          a.budgetMax == null ||
          a.budgetMin <= a.budgetMax,
        "Invalid budget range",
      );
      check(
        (fields.budgetMin == null && fields.budgetMax == null) ||
          fields.currency,
        "Include currency with budget",
      );
      patch.requirements = fields;
      break;
    }
    case "note":
      check(
        typeof body.note === "string" &&
          body.note.trim() &&
          body.note.length <= 1000,
      );
      event.note = sanitize(body.note, 1000);
      break;
    case "assign": {
      check(
        typeof body.consultant === "string" &&
          ObjectId.isValid(body.consultant),
      );
      const consultant = await c.db
        .collection("Consultant")
        .findOne({ _id: new ObjectId(body.consultant), available: true });
      check(consultant, "Consultant unavailable");
      patch.consultant = consultant.name;
      patch.consultantId = body.consultant;
      event.consultant = body.consultant;
      break;
    }
    case "potential":
    case "pending":
    case "followup":
      check(
        !assessment.excluded &&
          !o.possibleDuplicate &&
          (action === "pending" ||
            !["Rejected", "Duplicate"].includes(o.status)),
      );
      patch.workflow = {
        potential: "Potential buyer",
        pending: "Pending review",
        followup: "Follow-up",
      }[action];
      if (action === "pending") patch.status = "Pending";
      break;
    case "verify":
      check(
        body.checked === true && !assessment.excluded,
        "Check the original source and eligibility first",
      );
      if (body.publishedAt) {
        check(
          typeof body.publishedAt === "string" &&
            /^\d{4}-\d\d-\d\d$/.test(body.publishedAt) &&
            Date.parse(body.publishedAt) <= Date.now() &&
            new Date(body.publishedAt).toISOString().slice(0, 10) ===
              body.publishedAt,
        );
        patch.publishedAt = new Date(body.publishedAt);
      }
      patch.status = "Verified";
      patch.workflow = "Verified buyer";
      event.checked = true;
      break;
    case "duplicate":
      patch.status = "Duplicate";
      patch.workflow = "Duplicate";
      break;
    case "reject":
      patch.status = "Rejected";
      patch.workflow = "Rejected";
      break;
    case "convert": {
      check(
        assessment.qualified &&
          o.status === "Verified" &&
          body.processing === true &&
          body.terms === true &&
          body.contact === true &&
          typeof body.basis === "string" &&
          sanitize(body.basis).length >= 5,
        "Manual verification and all permissions required",
        403,
      );
      const a = { ...o.analysis, ...o.requirements };
      // Deterministic insert prevents duplicate leads after retries. Never update an existing customer.
      const _id = new ObjectId(hash("HBDiscovery:" + id).slice(0, 24));
      const permission = {
        actor,
        date: event.createdAt,
        basis: sanitize(body.basis),
        processing: true,
        terms: true,
        contact: true,
      };
      const lead = {
        _id,
        message: o.liveId
          ? "HB Discovery " + id
          : o.title + " " + o.description,
        lead_source: "hb_discovery",
        lead_status: "new",
        read: false,
        createdAt: event.createdAt,
        submitted_at: event.createdAt,
        preferred_language: o.language,
        ...(!o.liveId ? { source_page: o.url } : {}),
        assigned_agent: o.consultant,
        consultantId: o.consultantId,
        consultantName: o.consultant,
        city_interest: a.city,
        district_interest: a.district,
        property_type_interest: a.propertyType,
        room_type: a.rooms,
        budget_min: a.budgetMin,
        budget_max: a.budgetMax,
        currency: a.currency,
        timeline: a.timeline,
        purpose: a.purpose,
        lead_score: assessment.score,
        crm_payload: { discoveryId: id, permission },
      };
      await c.db
        .collection("ContactMessage")
        .updateOne(
          { _id, "crm_payload.discoveryId": id },
          { $setOnInsert: lead },
          { upsert: true },
        );
      event.permission = permission;
      patch.crmId = String(_id);
      patch.workflow = "Converted to CRM";
      break;
    }
    default:
      check(false);
  }
  if (Object.keys(patch).length)
    await c.results.updateOne({ _id: id }, { $set: patch });
  await c.reviews.insertOne(event);
}
