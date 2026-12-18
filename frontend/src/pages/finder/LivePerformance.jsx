import { useState } from "react";
import { Field, Grid, Check } from "./Ui";
import { money, useLabels } from "./format";

export default function LivePerformance({ panel, data, perform, busy }) {
  const tr = useLabels(),
    [dim, select] = useState("Query"),
    [q, set] = useState({
      language: "tr",
      source: data.settings.sources[0] || "Public",
      phrase: "",
    });
  const rows = panel.stats.filter((x) => x.dim === dim);
  const best = rows[0];
  const rate = (a, b) => (b ? ((100 * a) / b).toFixed(1) + "%" : "—");
  const cost = (x, n) => (n ? money(x.cost / 1e9 / n) : "—");
  const change = (k) => (v) => set({ ...q, [k]: v });
  return (
    <>
      <div className="lf-row">
        {["Query", "Language", "Platform"].map((k) => (
          <button
            className={dim === k ? "primary" : ""}
            key={k}
            onClick={() => select(k)}
          >
            {tr(k)}
          </button>
        ))}
      </div>
      {dim === "Query" && best?.potential > 0 && (
        <div className="lf-box">
          <strong>{tr("Top query by verified buyers per search")}</strong>
          <p dir="auto">{best.name}</p>
        </div>
      )}
      <p>
        {tr(
          "Platform totals count each targeted domain once per search. Costs are OpenAI only.",
        )}
      </p>
      <Grid
        rows={rows}
        columns={{
          [dim]: (r) =>
            dim === "Language" ? tr(r.name) : <span dir="auto">{r.name}</span>,
          "Searches consumed": (r) => r.searches,
          "Results discovered": (r) => r.found,
          "Unique candidates": (r) => r.unique,
          "Potential buyers": (r) => r.potential,
          "Verified buyers": (r) => r.verified,
          Investors: (r) => r.investors,
          "Hot opportunities": (r) => r.hot,
          "Duplicate rate": (r) => rate(r.duplicates, r.found),
          "Advertisement rate": (r) => rate(r.ads, r.found),
          "Cost per potential buyer": (r) => cost(r, r.potential),
          "Cost per verified buyer": (r) => cost(r, r.verified),
          "CRM conversion rate": (r) => rate(r.crm, r.verified),
        }}
      />
      <form
        className="lf-box"
        onSubmit={(e) => {
          e.preventDefault();
          perform("template", q);
        }}
      >
        <h3>{tr("New query")}</h3>
        <p>
          {tr(
            "Enabled custom phrases take priority within each language allocation.",
          )}
        </p>
        <div className="lf-fields">
          <Field
            name="Exact search phrase"
            required
            maxLength={140}
            value={q.phrase}
            onChange={change("phrase")}
          />
          <Field
            name="Language"
            options={["tr", "en", "fa", "ar", "ru"].map((x) => ({
              value: x,
              label: tr(x),
            }))}
            value={q.language}
            onChange={change("language")}
          />
          <Field
            name="Source"
            options={data.settings.sources.map((x) => ({
              value: x,
              label: tr(x),
            }))}
            value={q.source}
            onChange={change("source")}
          />
        </div>
        <button disabled={busy} className="primary">
          {tr("Save")}
        </button>
      </form>
      <fieldset className="lf-box" disabled={busy}>
        {panel.queries.map((t) => (
          <div key={t._id} className="hb-query">
            <Check
              name="Enabled"
              value={t.enabled}
              onChange={(enabled) =>
                perform("template", { id: t._id, enabled })
              }
            />
            <b>
              {tr(t.language)} · {tr(t.source)}
            </b>{" "}
            <span dir="auto">{t.phrases.join(" / ")}</span>
          </div>
        ))}
      </fieldset>
    </>
  );
}
