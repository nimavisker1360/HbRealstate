import { useState } from "react";
import { Modal, Pagination } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Check, Field, Tag, External } from "./Ui";
import { money, useLabels, fmtDate, label } from "./format";

const priority = (score) =>
  score == null
    ? "Unscored"
    : score >= 80
      ? "HOT"
      : score >= 60
        ? "WARM"
        : score >= 40
          ? "REVIEW"
          : "LOW";
const join = (...values) =>
  values.filter((x) => x != null && x !== "").join(" · ");
const drafts = {
  en: "Hello, are you still looking to buy? Could you confirm your preferred area and purchase timeline?",
  tr: "Merhaba, satın almak için hâlâ mülk arıyor musunuz? Tercih ettiğiniz bölgeyi ve alım zamanını paylaşabilir misiniz?",
  ru: "Здравствуйте! Вы ещё ищете недвижимость для покупки? Какой район и сроки покупки вам подходят?",
  fa: "سلام، هنوز به دنبال خرید ملک هستید؟ لطفاً منطقه و زمان مورد نظرتان برای خرید را بفرمایید.",
  ar: "مرحباً، هل ما زلت تبحث عن عقار للشراء؟ ما المنطقة والموعد المناسبان لك للشراء؟",
};
function Facts({ values }) {
  const tr = useLabels();
  return (
    <dl className="hb-facts">
      {Object.entries(values).map(([k, v]) => (
        <div key={k}>
          <dt>{tr(k)}</dt>
          <dd dir="auto">{v == null || v === "" ? "—" : v}</dd>
        </div>
      ))}
    </dl>
  );
}
function Info({ o, detail = false }) {
  const tr = useLabels(),
    a = { ...o.analysis, ...o.requirements },
    m = o.advanced || o.screening || {};
  return (
    <>
      <div className="lf-row">
        <b className={"hb-priority " + priority(o.score)}>
          {tr(priority(o.score))} {o.score ?? "—"}
        </b>
        <Tag value={o.status} />
        <strong>
          {tr(label(o.classification.toLowerCase().replaceAll("_", " ")))}
        </strong>
        {o.crmId && <Tag value="CRM" />}
        {o.outside && <Tag value="Outside filters" />}
      </div>
      <div className="hb-id">{o._id}</div>
      <h3 dir="auto">{o.title}</h3>
      <p dir="auto">{o.description || tr("Insufficient evidence")}</p>
      <External url={o.url}>{o.url}</External>
      <div className="hb-translations">
        <div>
          <small>{tr("Persian")}</small>
          <p dir="auto">
            {m.translationFa || o.screening?.translationFa || "—"}
          </p>
        </div>
        <div>
          <small>{tr("Turkish")}</small>
          <p dir="auto">
            {m.translationTr || o.screening?.translationTr || "—"}
          </p>
        </div>
      </div>
      <Facts
        values={{
          "Source platform": o.source,
          "Original language": tr(m.language || "unknown"),
          "Contact channel": tr("Public post only"),
          Location: join(a.country, a.city, a.district, a.neighborhood),
          "Property type": a.propertyType,
          Budget: join(
            a.budgetMin != null ? "≥ " + a.budgetMin : null,
            a.budgetMax != null ? "≤ " + a.budgetMax : null,
          ),
          Currency: a.currency,
          Rooms: a.rooms,
          "Minimum m²": a.minArea,
          Units: join(
            a.units,
            a.combinedBudget == null
              ? null
              : tr(a.combinedBudget ? "Combined budget" : "Per unit"),
          ),
          "Purchase timeline": a.timeline,
          Purpose: a.purpose,
          "Publication date": o.publishedAt?.slice(0, 10),
          "Date verification": tr(o.publishedAt ? "Verified" : "Unverified"),
          "Intent score": o.score,
          Confidence: a.confidence != null ? a.confidence + "%" : null,
          "Agency indicators": join(
            o.risk ? tr(o.risk) : null,
            m.agencySignals,
            m.professionalAgent ? tr("Real estate agent") : null,
            o.possibleDuplicate ? tr("Possible Duplicate") : null,
          ),
          "Matching properties":
            o.matchCount + " · " + o.confirmed + " " + tr("Confirmed"),
          "Analysis cost": money(o.cost / 1e9),
        }}
      />
      <p>
        <strong>{tr("AI explanation")}</strong> ·{" "}
        {a.reason || tr("Insufficient evidence")}
      </p>
      {detail && (
        <Facts
          values={{
            "Unverified Date Hint": o.dateHint,
            Luna: o.screening?.reason,
            Astra: o.advanced?.reason,
            Evidence: m.evidence,
            "Missing information": m.missingInformation,
            "Possible Duplicate": o.possibleDuplicate,
            CRM: o.crmId,
          }}
        />
      )}
    </>
  );
}
function Properties({ items }) {
  const tr = useLabels(),
    { i18n } = useTranslation();
  if (!items.length) return <p>{tr("No matching inventory")}</p>;
  return items.map((p) => (
    <section className="lf-box" key={p.id}>
      {p.image && <img src={p.image} alt="" referrerPolicy="no-referrer" />}
      <a href={p.url} target="_blank" rel="noopener noreferrer">
        {p.titles[i18n.language?.slice(0, 2)] || p.title} ↗
      </a>
      <h3>
        {p.percentage}% · {p.price.toLocaleString()} {p.currency}
      </h3>
      {p.internalOnly && (
        <p className="lf-budget">
          {tr(
            "Internal only. Confirm availability and quantity before any proposal.",
          )}
        </p>
      )}
      <Facts
        values={{
          Location: join(p.city, p.district, p.neighborhood),
          Rooms: p.rooms,
          "Area m²": p.area,
          Availability: tr(p.availability),
          "Confirmed until": p.available ? fmtDate(p.expires) : null,
          Units: p.units,
          Total: p.totalPrice + " " + p.currency,
          "Match explanation": p.reasons
            .map((r) =>
              r.startsWith("Price in")
                ? tr("Budget") + " " + p.currency
                : tr(label(r)),
            )
            .join(" · "),
          "Missing information": p.missing.map(tr).join(" · "),
        }}
      />
    </section>
  ));
}
export default function LiveCards({
  panel,
  run,
  chooseRun,
  request,
  advance,
  load,
  refresh,
  busy,
}) {
  const tr = useLabels(),
    { i18n } = useTranslation();
  const [dialog, open] = useState(null),
    [form, set] = useState({}),
    [pending, wait] = useState(false),
    [error, fail] = useState("");
  const [page, go] = useState(1),
    [group, filter] = useState("All");
  const rows = panel.items.filter(
    (o) =>
      group === "All" ||
      (group === "Potential buyers" && o.qualified && !o.outside) ||
      (group === "Verified" && o.status === "Verified") ||
      (group === "Manual review" && !o.excluded && !o.qualified) ||
      (group === "Excluded" && o.excluded) ||
      (group === "Outside filters" && o.outside),
  );
  const total = Math.max(1, Math.ceil(rows.length / 6)),
    index = Math.min(page, total) - 1;
  const show = (action, o) => {
    set({});
    fail("");
    open({ action, o });
  };
  const o = dialog?.o;
  const action = dialog?.action;
  const field = (k) => ({
    value: form[k],
    onChange: (v) => set({ ...form, [k]: v }),
  });
  async function send() {
    wait(true);
    try {
      await request("review", {
        id: o._id,
        action: {
          "Verify Buyer": "verify",
          Reject: "reject",
          "Mark as Duplicate": "duplicate",
          "Add to CRM": "convert",
        }[action],
        ...form,
      });
      open(null);
      await load();
      await refresh();
    } catch {
      fail("Review failed");
    } finally {
      wait(false);
    }
  }
  async function match(item) {
    show("View Matching Properties", item);
    wait(true);
    try {
      const r = await request("match", { id: item._id, internal: true });
      open({ action: "View Matching Properties", o: item, items: r.matches });
    } catch {
      fail("Refresh to resume");
    } finally {
      wait(false);
    }
  }
  const verify = action === "Verify Buyer",
    convert = action === "Add to CRM";
  return (
    <>
      <div className="lf-row lf-top">
        <h3>
          {tr("Opportunities")} · {rows.length}
        </h3>
        <Field
          name="Run history"
          options={[
            { label: tr("Latest 140"), value: "" },
            ...panel.runs.map((r) => ({
              value: r._id,
              label: fmtDate(r.startedAt) + " · " + r._id.slice(0, 8),
            })),
          ]}
          value={run}
          onChange={(v) => {
            go(1);
            chooseRun(v);
          }}
        />
        <Field
          name="Status"
          options={[
            "All",
            "Potential buyers",
            "Verified",
            "Manual review",
            "Excluded",
            "Outside filters",
          ].map((k) => ({ value: k, label: tr(k) }))}
          value={group}
          onChange={(v) => {
            go(1);
            filter(v);
          }}
        />
      </div>
      {!rows.length && <p className="lf-empty">{tr("No records")}</p>}
      <div className="hb-cards">
        {rows.slice(index * 6, index * 6 + 6).map((item) => (
          <article className="lf-box" key={item._id}>
            <Info o={item} />
            <div className="lf-row">
              <External url={item.url}>{tr("Open Original Post")}</External>
              <button onClick={() => show("View Buyer Details", item)}>
                {tr("View Buyer Details")}
              </button>
              <button
                disabled={!item.canAdvance || busy}
                onClick={() => advance(item._id)}
              >
                {tr("Analyze with Astra")}
              </button>
              <button disabled={!item.qualified} onClick={() => match(item)}>
                {tr("View Matching Properties")}
              </button>
              <button
                disabled={!item.qualified}
                onClick={() => show("Generate Response Draft", item)}
              >
                {tr("Generate Response Draft")}
              </button>
              {[
                "Verify Buyer",
                "Reject",
                "Add to CRM",
                "Mark as Duplicate",
              ].map((k) => (
                <button
                  key={k}
                  disabled={
                    busy ||
                    !!item.crmId ||
                    (k === "Add to CRM" &&
                      (item.status !== "Verified" || !item.qualified)) ||
                    (k === "Verify Buyer" &&
                      (item.excluded || item.status !== "Pending"))
                  }
                  onClick={() => show(k, item)}
                >
                  {tr(k)}
                </button>
              ))}
            </div>
          </article>
        ))}
      </div>
      {total > 1 && (
        <Pagination size="sm" total={total} value={index + 1} onChange={go} />
      )}
      <Modal
        opened={!!dialog}
        onClose={() => !pending && open(null)}
        title={action && tr(action)}
        size="lg"
        centered
      >
        {o && (
          <div className="lf hb-live">
            {error && (
              <p className="lf-budget" role="alert">
                {tr(error)}
              </p>
            )}
            {action === "View Buyer Details" ? (
              <Info o={o} detail />
            ) : action === "View Matching Properties" ? (
              dialog.items && <Properties items={dialog.items} />
            ) : action === "Generate Response Draft" ? (
              <>
                <p>{tr("draftHint")}</p>
                <textarea
                  rows={5}
                  aria-label={tr(action)}
                  dir="auto"
                  defaultValue={
                    o.advanced?.responseDraft ||
                    drafts[o.screening?.language] ||
                    drafts[i18n.language?.slice(0, 2)] ||
                    drafts.en
                  }
                />
              </>
            ) : (
              <>
                <External url={o.url}>{tr("Open Original Post")}</External>
                <p dir="auto">{o.title}</p>
                {verify && (
                  <>
                    <Field
                      type="date"
                      name="Verified publication date, if known"
                      {...field("publishedAt")}
                    />
                    <Check
                      name="I checked the original post, purchase intent, uniqueness and eligibility."
                      {...field("checked")}
                    />
                  </>
                )}
                {convert && (
                  <>
                    <p>
                      {tr(
                        "Only reviewed requirements and a discovery reference are transferred.",
                      )}
                    </p>
                    <Check
                      name="Processing permission confirmed"
                      {...field("processing")}
                    />
                    <Check
                      name="Source terms allow this use"
                      {...field("terms")}
                    />
                    <Check
                      name="Valid contact basis confirmed"
                      {...field("contact")}
                    />
                    <Field name="Document the basis" {...field("basis")} />
                  </>
                )}
                <button
                  className="primary"
                  disabled={
                    pending ||
                    (verify && !form.checked) ||
                    (convert &&
                      (!form.processing ||
                        !form.terms ||
                        !form.contact ||
                        !(form.basis?.trim().length >= 5)))
                  }
                  onClick={send}
                >
                  {tr(action)}
                </button>
              </>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
