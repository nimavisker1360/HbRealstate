import { useLabels, fmtDate, money, label } from "./format";
import { Facts, Field, Grid, Tag } from "./Ui";

const modes = {
  hybrid: "Hybrid mode",
  screening: "Screening only",
  advanced: "Advanced only",
  disabled: "Disable AI",
};
const choices = {
  screening: { id: "gpt-6-luna", brand: "GPT-6 Luna" },
  advanced: { id: "gpt-6.3-astra", brand: "GPT-6.3 Astra" },
};
const names = {
  screening: "Initial Screening",
  advanced: "Advanced Intelligence",
  legacy: "Previous analysis",
};

export function Controls({ settings: s, set, cfg }) {
  const tr = useLabels();
  return (
    <>
      <h3>{tr("Model routing")}</h3>
      <div className="lf-fields">
        <Field
          name="AI mode"
          value={s.mode}
          options={Object.entries(modes).map(([value, name]) => ({
            value,
            label: tr(name),
          }))}
          onChange={(mode) =>
            set({ ...s, mode, aiEnabled: mode !== "disabled" })
          }
        />
        {Object.entries(choices).map(([stage, { id, brand }]) => (
          <Field
            key={stage}
            name={names[stage]}
            value={s[stage + "Model"] ?? ""}
            options={[
              { value: "", label: tr("Server default") },
              { value: id, label: brand },
            ]}
            onChange={(value) => set({ ...s, [stage + "Model"]: value })}
          />
        ))}
        {[
          ["threshold", "Advanced threshold", 50, 100],
          ["screeningLimit", "Daily screenings", 0, cfg.screeningLimit],
          ["advancedLimit", "Daily advanced analyses", 0, cfg.advancedLimit],
          ["budget", "Monthly limit (USD)", 0, cfg.budget],
          ["retention", "Retention days", 1, 365],
        ].map(([key, name, min, max]) => (
          <Field
            key={key}
            name={name}
            value={s[key]}
            min={min}
            max={max}
            step={key === "budget" ? 0.01 : 1}
            type="number"
            required
            onChange={(v) => set({ ...s, [key]: v })}
          />
        ))}
      </div>
      <p>{tr("routingHint")}</p>
    </>
  );
}

export function HybridPanel({ data, send, showDetails }) {
  const tr = useLabels();
  const { usage: u, metrics: m, settings: s, cfg } = data;
  const queue = data.results
    .filter((o) => o.queue === "advanced")
    .sort((a, b) => b.ranking - a.ranking);
  return (
    <section className="lf-hybrid">
      <div className="lf-row lf-top">
        <h3>{tr("Hybrid AI control panel")}</h3>
        <button type="button" onClick={() => send("models")}>
          {tr("Test model availability")}
        </button>
      </div>
      <div className="lf-row">
        <Tag value={modes[s.mode]} />
        <Tag value={cfg.aiReady ? "Configured" : "Disabled"} />
        <Tag value={data.pilot.status} />
      </div>
      <p>{tr("pilotGate")}</p>
      <section className="lf-box">
        <div className="lf-row lf-top">
          <strong>
            {tr("Monthly spending")} · {money(u.monthlyCost)} /{" "}
            {money(s.budget)}
          </strong>
          <span>
            {tr("Remaining budget")} · {money(u.remaining)}
          </span>
        </div>
        <progress
          aria-label={tr("Monthly spending")}
          max={s.budget || 1}
          value={s.budget ? u.monthlyCost : 1}
        />
        <div className="lf-row lf-top">
          <small>
            {tr("Reported usage")} {money(u.reported)}
          </small>
          <small>
            {tr("Reserved or unconfirmed")}{" "}
            {money(Math.max(0, u.monthlyCost - u.reported))}
          </small>
        </div>
        <Facts
          data={{
            pendingAdvanced: m.pendingAdvanced,
            rejectedAds: m.rejectedAds,
            potentialDirectBuyers: m.directBuyers,
            potentialInvestors: m.investors,
            humanVerified: m.verified,
            costPerVerified: money(u.perVerified),
          }}
        />
      </section>
      <div className="lf-charts">
        {u.models.map((model) => {
          const { stage, totals: t, status } = model;
          return (
            <section key={stage}>
              <div className="lf-row lf-top">
                <strong>
                  {model.model === choices[stage].id &&
                    choices[stage].brand + " — "}
                  {tr(names[stage])}
                </strong>
                <Tag
                  value={
                    !model.maximum
                      ? "No verified price"
                      : !status
                        ? "Not checked"
                        : status.available
                          ? "Available"
                          : "Unavailable"
                  }
                />
              </div>
              <h3>{model.model}</h3>
              <strong>
                {model.used} · {tr("Today")} · {money(t.amount / 1e9)}{" "}
                {tr("this month")}
              </strong>
              <small>
                {tr("Stage quota")} · {model.quotaUsed} / {model.limit}
              </small>
              <progress
                max={model.limit || 1}
                value={model.quotaUsed}
                aria-label={tr(names[stage])}
              />
              <Facts
                data={{
                  metadataChecked: fmtDate(status?.checkedAt),
                  lastInference: model.lastSuccess
                    ? fmtDate(model.lastSuccess)
                    : tr("Not verified"),
                  maximumPerCall: money(model.maximum),
                  remainingToday:
                    model.enabled && status?.available !== false
                      ? model.remaining
                      : 0,
                  input: t.input,
                  cached: t.cached,
                  cacheWrites: t.write,
                  output: t.output,
                  reasoning: t.reasoning,
                }}
              />
              {status?.shutdown && (
                <p role="alert">
                  {tr("Scheduled shutdown")} · {status.shutdown}
                </p>
              )}
              {model.pricing && (
                <small>
                  {tr("USD per million tokens")} · {tr("Input")}{" "}
                  {model.pricing.input} · {tr("Cached")} {model.pricing.cached}{" "}
                  · {tr("Output")} {model.pricing.output} · {tr("Write")} (30m /
                  12h) {model.pricing.write} / {model.pricing.longWrite}
                </small>
              )}
            </section>
          );
        })}
      </div>
      <p>{tr("capacityHint")}</p>
      <details open={queue.length > 0}>
        <summary>
          {tr("Pending Advanced")} ({queue.length})
        </summary>
        <Grid
          rows={queue.map((o) => ({
            ...o,
            score: o.screening?.score ?? o.score,
          }))}
          columns={{
            title: null,
            score: null,
            workflow: (o) => tr(o.workflow),
          }}
          actions={(o) => (
            <button onClick={() => showDetails(o)}>{tr("Details")}</button>
          )}
        />
      </details>
    </section>
  );
}

export function BuyerAnalysis({ item: o, data, send }) {
  const tr = useLabels();
  const current = o.advanced || o.screening;
  const running = data.pilot.status === "Running";
  const enabled = (stage) =>
    running &&
    data.usage.models.some(
      (m) => m.stage === stage && m.enabled && m.remaining > 0,
    );
  const id = o._id;
  const action = (key) => send("review", { id, action: key });
  return (
    <section className="lf-hybrid">
      <div className="lf-row">
        <Tag value={o.workflow} />
        {o.queue && <Tag value={names[o.queue]} />}
        {o.aiState && <Tag value={o.aiState} />}
      </div>
      <Facts
        data={{
          detectedLanguage: o.detectedLanguage,
          analysisCost: money(o.analysisCost),
          publicationVerified: o.publishedAt
            ? tr("Verified")
            : tr("Not checked"),
          preliminaryScore: o.screening?.score,
          buyerScore: current?.score ?? o.score,
          confidence: current?.confidence ?? o.analysis?.confidence,
          matchingProperties: o.matchCount,
        }}
      />
      {["translationTr", "translationEn"].map((k) => (
        <div key={k}>
          <strong>{tr(label(k))}</strong>
          <p dir="auto">{o.advanced?.[k] || o.screening?.[k] || "—"}</p>
        </div>
      ))}
      {["screening", "advanced"].map((stage) => (
        <details key={stage} open={!!o[stage]}>
          <summary>
            {tr(names[stage])} ·{" "}
            {o.history
              ?.slice()
              .reverse()
              .find((e) => e.stage === stage)?.model ||
              (o[stage]
                ? tr("Unknown")
                : data.usage.models.find((m) => m.stage === stage)?.model)}
          </summary>
          {o[stage] ? <Facts data={o[stage]} /> : <p>{tr("Not analyzed")}</p>}
        </details>
      ))}
      {!!o.history?.length && (
        <details>
          <summary>
            {tr("Analysis history")} ({o.history.length})
          </summary>
          {o.history.map((event, i) => (
            <details key={i}>
              <summary>
                {event.model || tr(names[event.stage])} ·{" "}
                {fmtDate(event.createdAt)} ·{" "}
                {money(event.amount == null ? null : event.amount / 1e9)}
              </summary>
              <Facts data={event.output} />
            </details>
          ))}
        </details>
      )}
      {o.advanced?.responseDraft && !o.excluded && <p>{tr("draftHint")}</p>}
      {!o.crmId && (
        <>
          <div className="lf-row">
            <button
              disabled={!o.queue || !enabled(o.queue)}
              onClick={() => send("analyze", { id })}
            >
              {tr("Analyze selected candidate")}
            </button>
            <button
              disabled={!o.canAdvance || !enabled("advanced")}
              onClick={() => send("reanalyze", { id })}
            >
              {tr("Reanalyze with Astra")}
            </button>
          </div>
          <p>{tr("dedupHint")}</p>
          {!o.excluded && !o.possibleDuplicate && (
            <div className="lf-row">
              <button onClick={() => action("pending")}>
                {tr("Pending review")}
              </button>
              {!["Rejected", "Duplicate"].includes(o.status) && (
                <>
                  <button onClick={() => action("potential")}>
                    {tr("Potential buyer")}
                  </button>
                  <button onClick={() => action("followup")}>
                    {tr("Follow-up")}
                  </button>
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
