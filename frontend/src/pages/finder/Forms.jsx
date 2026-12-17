import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Check, Field, Facts, Tag, External } from "./Ui";
import { label, fmtDate, money, useLabels } from "./format";

const sources = ["Facebook", "Reddit", "Expat", "Forum", "Public"];
export function Settings({ data, send }) {
  const [s, set] = useState({
    ...data.settings,
    domains: data.settings.domains.join(", "),
  });
  const tr = useLabels();
  const change = (k) => (v) => set({ ...s, [k]: v });
  const numbers = (k) => (
    <div className="lf-fields">
      {Object.entries(s[k]).map(([name, value]) => (
        <Field
          key={name}
          name={label(name)}
          type="number"
          min="0"
          max="100"
          value={value}
          onChange={(v) => change(k)({ ...s[k], [name]: v })}
        />
      ))}
    </div>
  );
  return (
    <form
      className="lf-box"
      onSubmit={(e) => {
        e.preventDefault();
        send("settings", {
          version: data.version,
          settings: {
            ...s,
            domains: s.domains
              .toLowerCase()
              .split(",")
              .map((d) => d.trim())
              .filter(Boolean),
          },
        });
      }}
    >
      <h3>Daily allocation · {data.cfg.daily} maximum</h3>
      {numbers("allocation")}
      <h3>Score weights · capped at 100</h3>
      {numbers("weights")}
      <h3>OpenAI · {data.cfg.model}</h3>
      <Check
        name="Enable classification within server limits"
        value={s.aiEnabled}
        onChange={change("aiEnabled")}
      />
      <p>
        Confirm prices for this model before saving. Zero prices disable
        analysis.
      </p>
      <div className="lf-fields">
        {["budget", "inputRate", "outputRate", "retention"].map((k, i) => (
          <Field
            key={k}
            type="number"
            step={i === 3 ? 1 : "any"}
            min={i === 3 ? 1 : 0}
            name={
              [
                "Monthly USD",
                "USD / 1M input",
                "USD / 1M output",
                "Retention days",
              ][i]
            }
            value={s[k]}
            onChange={change(k)}
          />
        ))}
      </div>
      <h3>Permitted public sources</h3>
      <p>
        Enable only where search, review and processing are permitted. Public
        queries use the domain list below.
      </p>
      <div className="lf-row">
        {sources.map((k) => (
          <Check
            key={k}
            name={k}
            value={s.sources.includes(k)}
            onChange={(v) =>
              change("sources")(
                v ? [...s.sources, k] : s.sources.filter((x) => x !== k),
              )
            }
          />
        ))}
      </div>
      <Field
        name="Approved public domains"
        value={s.domains}
        onChange={change("domains")}
      />
      <Check
        name="Allow manual Google Maps business searches"
        value={s.partners}
        onChange={change("partners")}
      />
      <div className="lf-row">
        <button className="primary">{tr("Save")}</button>
        <button
          type="button"
          onClick={() =>
            window.confirm(
              "Delete discovery data older than the saved retention period?",
            ) && send("cleanup")
          }
        >
          Apply saved retention now
        </button>
      </div>
    </form>
  );
}
export function Query({ item, data, send }) {
  const tr = useLabels();
  const [q, set] = useState(
    item || {
      language: "tr",
      source: "Facebook",
      location: "Istanbul",
      phrase: "",
      enabled: true,
      range: 7,
    },
  );
  const change = (k) => (v) => set({ ...q, [k]: v });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send("query", { ...q, id: item?._id });
      }}
    >
      <Field
        name="Exact search phrase"
        required
        maxLength={180}
        value={q.phrase}
        onChange={change("phrase")}
      />
      <Field
        name="Target location"
        value={q.location}
        list="locations"
        required
        onChange={change("location")}
      />
      <datalist id="locations">
        {data.regions.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </datalist>
      <div className="lf-fields">
        <Field
          name="Language"
          options={Object.keys(data.settings.allocation)}
          value={q.language}
          onChange={change("language")}
        />
        <Field
          name="Source"
          options={sources}
          value={q.source}
          onChange={change("source")}
        />
        <Field
          name="Date range"
          options={[1, 7, 30, 90].map((n) => ({
            value: n,
            label: n === 1 ? "Last 24 hours" : "Last " + n + " days",
          }))}
          value={q.range}
          onChange={(v) => change("range")(Number(v))}
        />
      </div>
      <Check name="Enabled" value={q.enabled} onChange={change("enabled")} />
      <button className="primary">{tr("Save")}</button>
    </form>
  );
}
export function Start({ data, send }) {
  const { settings: s, cfg, queries } = data;
  const enabled = queries.filter(
    (q) =>
      q.enabled && s.sources.includes(q.source) && s.allocation[q.language],
  );
  const start = Date.now();
  return (
    <>
      <Facts
        data={{
          allocation: Object.entries(s.allocation)
            .filter(([, n]) => n)
            .map(([k, n]) => k + " × " + n),
          maxSearches: cfg.total,
          schedule: cfg.cron ? "Daily" : "Manual only",
          estimatedAI: cfg.aiReady
            ? "Up to " +
              20 * cfg.days +
              " calls · " +
              money(cfg.maxCost * 20 * cfg.days) +
              " maximum before monthly cap"
            : "Off",
          monthlyBudget: money(s.budget),
          start: fmtDate(start),
          end: fmtDate(start + cfg.days * 86400000),
          regions: [...new Set(enabled.map((q) => q.location))],
        }}
      />
      <p>
        Europe/Istanbul. Confirm permission for enabled sources before starting.
        Pauses do not extend the deadline. No automatic messages.
      </p>
      <button
        className="primary"
        disabled={!cfg.enabled}
        onClick={() => send("start")}
      >
        Start {cfg.days}-Day Pilot
      </button>
    </>
  );
}
export function Availability({ item, send }) {
  const [type, setType] = useState(item.type),
    [paymentTerms, setTerms] = useState(item.paymentTerms || "");
  return (
    <>
      <h3 dir="auto">{item.displayTitle || item.id}</h3>
      <p>
        {item.id} · {item.transaction || "Unknown transaction"} ·{" "}
        {item.publication}
      </p>
      <p>
        Confirm current commercial availability with the responsible consultant.
        Confirmation expires in 24 hours or when the listing changes.
      </p>
      <Field name="Verified property type" value={type} onChange={setType} />
      <Field name="Payment terms" value={paymentTerms} onChange={setTerms} />
      <button
        className="primary"
        onClick={() =>
          send("availability", {
            id: item.id,
            available: true,
            type,
            paymentTerms,
          })
        }
      >
        Confirm available
      </button>
    </>
  );
}
export function Details({ item: o, data, send, find }) {
  const [form, set] = useState({});
  const field = (k) => ({
    value: form[k],
    onChange: (v) => set({ ...form, [k]: v }),
  });
  const id = o._id;
  const [requirements, setRequirements] = useState(o.requirements || {});
  const review = (action) => send("review", { id, action, ...form });
  const tr = useLabels();
  return (
    <>
      <div className="lf-row">
        <Tag value={o.status} />
        <Tag value={o.classification} />
        <External url={o.url}>{tr("Original post")}</External>
      </div>
      <h3 dir="auto">{o.title}</h3>
      <p dir="auto">{o.description}</p>
      <Facts
        data={{
          id,
          source: o.source,
          language: o.language,
          discovered: fmtDate(o.createdAt),
          unverifiedDateHint: o.dateHint,
          published: o.publishedAt?.slice(0, 10),
          possibleDuplicate: o.possibleDuplicate,
          consultant: o.consultant,
          crm: o.crmId,
        }}
      />
      <h3>
        {o.score} / 100 · {o.priority}
      </h3>
      <p>{o.reasons.join(" · ") || "No scoring evidence"}</p>
      {o.analysis && <Facts data={o.analysis} />}
      <div className="lf-row">
        <button disabled={!o.qualified} onClick={() => find(o)}>
          Find Matching Properties
        </button>
        {!o.crmId && (
          <>
            <button
              disabled={
                !!o.block ||
                !data.cfg.aiReady ||
                !["Verified", "Pending"].includes(o.status)
              }
              onClick={() => send("reanalyze", { id })}
            >
              {tr("Re-analyze")}
            </button>
            <button onClick={() => review("duplicate")}>
              {tr("Mark as Duplicate")}
            </button>
            <button onClick={() => review("reject")}>{tr("Reject")}</button>
          </>
        )}
        <button
          className="danger"
          onClick={() =>
            window.confirm(
              "Delete discovery record and reviews? CRM leads are retained.",
            ) && review("delete")
          }
        >
          Delete
        </button>
      </div>
      {data.reviews
        .filter((r) => r.result === id)
        .map((r) => (
          <p key={r._id}>
            {fmtDate(r.createdAt)} · {r.action} {r.note}
          </p>
        ))}
      {!o.crmId && (
        <>
          <Field name="Internal note" maxLength={1000} {...field("note")} />
          <button disabled={!form.note} onClick={() => review("note")}>
            Add Internal Note
          </button>
          <Field
            name="Consultant"
            options={[
              { label: "Choose…", value: "" },
              ...data.consultants.map((x) => ({ value: x._id, label: x.name })),
            ]}
            {...field("consultant")}
          />
          <button disabled={!form.consultant} onClick={() => review("assign")}>
            Assign Consultant
          </button>
          {!o.excluded && (
            <>
              <details>
                <summary>Record confirmed requirements</summary>
                <p>
                  These fields override AI suggestions for scoring, property
                  matching and CRM. Leave unknown fields blank.
                </p>
                <div className="lf-fields">
                  {[
                    "country",
                    "city",
                    "district",
                    "neighborhood",
                    "propertyType",
                    "rooms",
                    "minArea",
                    "budgetMin",
                    "budgetMax",
                    "currency",
                    "paymentTerms",
                    "deliveryStatus",
                    "timeline",
                  ].map((k) => (
                    <Field
                      key={k}
                      name={label(k)}
                      value={requirements[k]}
                      onChange={(v) =>
                        setRequirements({ ...requirements, [k]: v })
                      }
                    />
                  ))}
                </div>
                <button
                  onClick={() =>
                    send("review", { id, action: "requirements", requirements })
                  }
                >
                  Save requirements
                </button>
              </details>
              <h3>Human verification</h3>
              <Field
                type="date"
                name="Verified publication date, if known"
                {...field("publishedAt")}
              />
              <Check
                name="I checked the original post, purchase intent, uniqueness and eligibility."
                {...field("checked")}
              />
              <button disabled={!form.checked} onClick={() => review("verify")}>
                {tr("Mark as Verified")}
              </button>
            </>
          )}
          {o.status === "Verified" && o.qualified && (
            <>
              <h3>CRM permission</h3>
              <Check
                name="Processing permission confirmed"
                {...field("processing")}
              />
              <Check name="Source terms allow this use" {...field("terms")} />
              <Check
                name="Valid contact basis confirmed"
                {...field("contact")}
              />
              <Field name="Document the basis" {...field("basis")} />
              <button
                className="primary"
                disabled={
                  !form.processing ||
                  !form.terms ||
                  !form.contact ||
                  !(form.basis?.trim().length >= 5)
                }
                onClick={() => review("convert")}
              >
                {tr("Convert to CRM Lead")}
              </button>
            </>
          )}
        </>
      )}
    </>
  );
}
export function Matches({ items }) {
  const { i18n } = useTranslation();
  const lang = i18n.language?.split("-")[0];
  return items.length ? (
    items.map((p) => (
      <section className="lf-box" key={p.id}>
        {p.image && (
          <img
            loading="lazy"
            referrerPolicy="no-referrer"
            src={p.image}
            alt=""
          />
        )}
        <Link to={p.url} dir="auto">
          {p.titles[lang] || p.title} ↗
        </Link>
        <h3>
          {p.percentage}% · {Number(p.price).toLocaleString()} {p.currency}
        </h3>
        <Facts
          data={{
            country: p.country,
            city: p.city,
            district: p.district,
            neighborhood: p.neighborhood,
            type: p.type,
            priceSource: p.priceSource,
            unit: p.unitLabel,
            buildingAge: p.buildingAge,
            rooms: p.rooms,
            areaM2: p.area,
            availableUntil: fmtDate(p.expires),
            matched: p.reasons,
            missing: p.missing,
          }}
        />
      </section>
    ))
  ) : (
    <p className="lf-empty">
      No suitable property with verified availability and compatible
      requirements.
    </p>
  );
}
