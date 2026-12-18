import { useEffect, useState, useCallback } from "react";
import { Modal, Loader } from "@mantine/core";
import { FiEye, FiSearch, FiSquare, FiRefreshCw, FiLock } from "react-icons/fi";
import { Field, Check, Tag } from "./Ui";
import { money, useLabels, fmtDate } from "./format";
import LiveCards from "./LiveCards";
import LivePerformance from "./LivePerformance";

const usd = (n) => money(n / 1e9);
const languages = ["tr", "en", "fa", "ar", "ru"];
const properties = [
  "Apartment",
  "Villa",
  "Residence",
  "Commercial property",
  "Office",
  "Land",
  "Investment project",
  "Hotel",
];
const buyers = [
  "Direct buyer",
  "Investor",
  "Commercial buyer",
  "Land buyer",
  "Buyer seeking an agent",
];
function Filters({ data, value: f, onChange, disabled }) {
  const tr = useLabels();
  function field(key, name, props = {}) {
    return (
      <Field
        key={key}
        name={name}
        value={f[key]}
        onChange={(v) =>
          onChange({
            ...f,
            [key]: v,
            ...(key === "country"
              ? {
                  city: v === "Turkey" ? "Istanbul" : "",
                  district: "",
                  neighborhood: "",
                }
              : {}),
          })
        }
        {...props}
      />
    );
  }
  const choice = (key, name, options, all = "All") =>
    field(key, name, {
      options: [
        { value: "", label: tr(all) },
        ...options.map((x) => ({ value: x, label: tr(x) })),
      ],
    });
  return (
    <fieldset className="lf-fields" disabled={disabled}>
      {field("country", "Country", {
        options: data.markets.map((x) => ({ value: x, label: tr(x) })),
      })}
      {field("city", "City", { list: "hb-regions", maxLength: 60 })}
      {field("district", "District", {
        list: "hb-regions",
        maxLength: 60,
        placeholder: tr("All"),
      })}
      {field("neighborhood", "Neighborhood", {
        list: "hb-regions",
        maxLength: 60,
        placeholder: tr("All"),
      })}
      <datalist id="hb-regions">
        {data.regions
          .filter((x) => x !== "Northern Cyprus")
          .map((x) => (
            <option value={x} key={x} />
          ))}
      </datalist>
      {choice("property", "Property type", properties, "All property types")}
      {choice("buyer", "Buyer type", buyers)}
      {choice("language", "Language", languages)}
      {choice(
        "source",
        "Source platform",
        data.settings.sources,
        "Template default",
      )}
      {field("min", "Minimum budget", { type: "number", min: 1, max: 1e12 })}
      {field("max", "Maximum budget", {
        type: "number",
        min: f.min || 1,
        max: 1e12,
      })}
      {choice("currency", "Currency", ["USD", "TRY", "EUR", "GBP"])}
      {field("range", "Publication date range", {
        options: [1, 3, 7, 14, 30].map((n) => ({
          value: n,
          label: tr(n === 1 ? "Last 24 hours" : "Last " + n + " days"),
        })),
      })}
      {field("maxSearches", "Maximum searches", {
        type: "number",
        min: 1,
        max: 7,
        required: true,
      })}
      {field("maxCost", "Maximum AI cost (USD)", {
        type: "number",
        min: 0,
        max: 0.5,
        step: 0.001,
        required: true,
      })}
    </fieldset>
  );
}
function Numbers({ rows }) {
  const tr = useLabels();
  return (
    <dl className="hb-numbers">
      {Object.entries(rows).map(([key, v]) => (
        <div key={key}>
          <dt>{tr(key)}</dt>
          <dd>{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
export function SearchPlan({ plan: p }) {
  const tr = useLabels();
  return (
    <>
      <Numbers
        rows={{
          "SerpApi credits left": p.balance,
          "Daily credits left": p.daily,
          "Maximum credits": p.queries.length,
          "Maximum Luna requests": p.screening,
          "Maximum Astra requests": p.advanced,
          "Maximum OpenAI cost": usd(p.budget),
          "Monthly budget left": usd(p.monthly),
        }}
      />
      {p.target && <p>Astra · {p.target}</p>}
      {!p.target && !p.queries.length && (
        <p className="lf-budget">{tr("No capacity")}</p>
      )}
      {p.queries.map(({ key, params, domains }, i) => (
        <section key={key} className="hb-query">
          <b>
            {i + 1} · {tr(params.hl)} · {domains.join(" / ")}
          </b>
          <small>
            {" "}
            {params.gl.toUpperCase()} · {params.tbs}
          </small>
          <div dir="auto">{params.q}</div>
        </section>
      ))}
      <p>
        {tr(
          "Cost takes priority over request counts. Uncertain charges remain reserved.",
        )}
      </p>
    </>
  );
}
function Progress({ live: l, preview }) {
  const tr = useLabels(),
    c = l?.counts;
  return (
    <section className="lf-box lf-hybrid hb-progress" aria-live="polite">
      <div className="lf-row lf-top">
        <h3>{tr("Run progress")}</h3>
        <Tag value={preview ? "Preview" : l?.stage || "Idle"} />
      </div>
      {l && (
        <>
          <small>
            {l.id} · {fmtDate(l.createdAt)}
          </small>
          <details>
            <summary>{tr("Confirmed plan")}</summary>
            <SearchPlan plan={l.plan} />
          </details>
          {!!l.plan.queries.length && (
            <progress
              aria-label={tr("Searches completed")}
              value={c.completed}
              max={l.plan.queries.length}
            />
          )}
          <Numbers
            rows={{
              "Searches completed": c.completed,
              "Searches remaining": l.remaining,
              "Results discovered": c.found,
              Duplicates: c.duplicates,
              "Ads filtered": c.ads,
              "Luna analyses": c.screened,
              "Astra analyses": c.advanced,
              "Potential direct buyers": c.direct,
              Investors: c.investors,
              "Hot opportunities": c.hot,
              "Spent or reserved": usd(l.spent),
              "Run budget left": usd(Math.max(0, l.plan.budget - l.spent)),
            }}
          />
          {l.active && (
            <p>
              {tr(
                l.owner
                  ? "Processing continues while this panel is open. Reopen to resume."
                  : "Only the initiating administrator can resume",
              )}
            </p>
          )}
          {l.cancelled && (
            <p>
              {tr(
                "In-flight requests may finish. No further requests will start.",
              )}
            </p>
          )}
          {l.errors.map((e, i) => (
            <p key={i} role="alert">
              {tr(e)}
            </p>
          ))}
        </>
      )}
    </section>
  );
}
export default function Live({ data, request, refresh, initial = null }) {
  const tr = useLabels();
  const [f, set] = useState({
    country: "Turkey",
    city: "Istanbul",
    maxSearches: Math.min(7, data.cfg.daily || 7),
    maxCost: 0.5,
    range: 14,
  });
  const [panel, setPanel] = useState(initial),
    [live, setLive] = useState(initial?.live);
  const [preview, setPreview] = useState(null),
    [dialog, open] = useState(null),
    [checked, confirm] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, fail] = useState(""),
    [view, select] = useState("Discovery"),
    [run, chooseRun] = useState("");
  const call = useCallback(
    (action, b = {}) => request("live/" + action, b),
    [request],
  );
  const report = useCallback(
    (e) => fail(e.response?.data?.message || "Refresh to resume"),
    [],
  );
  const load = useCallback(async () => {
    try {
      const next = await call("dashboard", { run });
      setPanel(next);
      setLive(next.live);
      fail("");
      if (next.live?.active && next.live.plan.filters && !next.live.plan.target)
        set(next.live.plan.filters);
    } catch (e) {
      report(e);
    }
  }, [call, run, report]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (!live?.active || error) return;
    let current = true;
    const timer = setTimeout(
      async () => {
        try {
          let next;
          try {
            next = live.owner
              ? await call("step", { id: live.id, revision: live.revision })
              : await call("status");
          } catch (e) {
            if (e.response?.status !== 409) throw e;
            next = await call("status");
          }
          if (!current) return;
          setLive(next.live);
          if (!next.live?.active) {
            await load();
            refresh();
          }
        } catch (e) {
          if (current) report(e);
        }
      },
      live.owner ? 1300 : 4500,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [live, call, error, load, refresh, report]);
  async function perform(action, b = {}) {
    setBusy(true);
    fail("");
    try {
      const result = await call(action, b);
      if (action === "preview") {
        setPreview(result.plan);
        return;
      }
      if (action === "quote") {
        confirm(false);
        open(result);
        return;
      }
      if (action === "start") {
        open(null);
        setPreview(null);
        chooseRun("");
        select("Discovery");
      }
      if (action === "stop") {
        setLive(result.live);
        refresh();
      }
      await load();
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  const active = !!live?.active;
  const filters = {
    ...f,
    range: Number(f.range),
    min: f.min || null,
    max: f.max || null,
  };
  const form = (
    <form
      className="lf-box"
      onSubmit={(e) => {
        e.preventDefault();
        if ((f.min || f.max) && !f.currency) {
          fail("Budget requires currency");
          return;
        }
        perform(
          e.nativeEvent.submitter?.value === "quote" ? "quote" : "preview",
          { filters },
        );
      }}
    >
      <div className="lf-row lf-top">
        <h3>{tr("Search criteria")}</h3>
        <small>
          {tr("Daily limit")} · {data.cfg.daily} &nbsp; / &nbsp;{" "}
          {tr("Monthly AI budget")} · {money(data.settings.budget)}
        </small>
      </div>
      <div className="hb-locations">
        {data.regions
          .filter((r) => r !== "Northern Cyprus")
          .map((r) => (
            <button
              type="button"
              disabled={busy || active}
              key={r}
              onClick={() => {
                const area = [
                  "Akbatı",
                  "Koza Mahallesi",
                  "Bahçeşehir",
                ].includes(r);
                set({
                  ...f,
                  country: "Turkey",
                  city: "Istanbul",
                  district: area || r === "Istanbul" ? "" : r,
                  neighborhood: area ? r : "",
                });
                setPreview(null);
                fail("");
              }}
            >
              {r}
            </button>
          ))}
      </div>
      <Filters
        data={data}
        value={f}
        onChange={(v) => {
          set(v);
          setPreview(null);
          fail("");
        }}
        disabled={busy || active}
      />
      <p>
        <FiLock />{" "}
        {tr(
          "Only indexed public excerpts. Search dates do not verify publication.",
        )}
      </p>
      <div className="lf-row">
        <button disabled={busy || active} value="preview">
          <FiEye />
          {tr("Preview Searches")}
        </button>
        <button
          className="primary"
          disabled={busy || active || !data.cfg.enabled}
          value="quote"
        >
          <FiSearch />
          {tr("Find Buyers Now")}
        </button>
        <button
          className="danger"
          type="button"
          disabled={!active || busy}
          onClick={() => perform("stop", { id: live.id })}
        >
          <FiSquare />
          {tr("Stop Discovery")}
        </button>
        {busy && <Loader size="sm" />}
      </div>
      {!data.cfg.enabled && <p>{tr("Search disabled")}</p>}
    </form>
  );
  return (
    <div className="hb-live">
      <div className="lf-row hb-tabs">
        {["Discovery", "Opportunities", "Source Performance"].map((x) => (
          <button
            key={x}
            className={view === x ? "primary" : ""}
            onClick={() => select(x)}
          >
            {tr(x)}
          </button>
        ))}
        <button
          aria-label={tr("Refresh")}
          onClick={() => {
            load();
            refresh();
          }}
        >
          <FiRefreshCw />
        </button>
      </div>
      {error && (
        <p role="alert" className="lf-budget">
          {tr(error)}
        </p>
      )}
      {active && (
        <>
          <Progress live={live} />
          {view !== "Discovery" && (
            <button
              className="danger"
              disabled={busy}
              onClick={() => perform("stop", { id: live.id })}
            >
              <FiSquare />
              {tr("Stop Discovery")}
            </button>
          )}
        </>
      )}
      {view === "Discovery" && (
        <>
          {form}
          {preview && (
            <section className="lf-box">
              <h3>
                {tr("Preview")} · {tr("No credits used")}
              </h3>
              <SearchPlan plan={preview} />
            </section>
          )}
          {!active && <Progress live={live} preview={preview} />}
        </>
      )}
      {!panel ? (
        <Loader />
      ) : view === "Source Performance" ? (
        <LivePerformance
          panel={panel}
          data={data}
          busy={busy || active}
          perform={perform}
        />
      ) : (
        <LiveCards
          panel={panel}
          run={run}
          chooseRun={chooseRun}
          request={request}
          load={load}
          refresh={refresh}
          busy={busy || active}
          advance={(target) =>
            perform("quote", { target, filters: { maxCost: f.maxCost } })
          }
        />
      )}
      <Modal
        opened={!!dialog}
        onClose={() => !busy && open(null)}
        title={tr("Confirm discovery")}
        size="xl"
        centered
      >
        {dialog && (
          <div className="lf hb-live">
            <SearchPlan plan={dialog.plan} />
            <p>
              {tr("Confirmation expires")} · {fmtDate(dialog.expires)}
            </p>
            <Check
              name="I confirm source permissions and authorize these requests and spending limits."
              value={checked}
              onChange={confirm}
            />
            {error && (
              <p role="alert" className="lf-budget">
                {tr(error)}
              </p>
            )}
            <div className="lf-row">
              <button onClick={() => open(null)} disabled={busy}>
                {tr("Cancel")}
              </button>
              <button
                className="primary"
                disabled={!checked || busy}
                onClick={() =>
                  perform("start", {
                    confirmed: true,
                    permissions: checked,
                    id: dialog.id,
                    idempotencyKey: dialog.id,
                  })
                }
              >
                {tr("Confirm and start")}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
