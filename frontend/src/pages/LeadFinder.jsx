import { useCallback, useContext, useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { Modal, Skeleton, Loader } from "@mantine/core";
import { toast } from "react-toastify";
import {
  FiGrid,
  FiRadio,
  FiSearch,
  FiList,
  FiStar,
  FiHome,
  FiBriefcase,
  FiClock,
  FiSettings,
  FiBarChart2,
  FiActivity,
  FiRefreshCw,
} from "react-icons/fi";
import useAdmin from "../hooks/useAdmin";
import UserDetailContext from "../context/UserDetailContext";
import { api } from "../utils/api";
import { Grid, Tag, External, Overview, Field, Facts } from "./finder/Ui";
import { HybridPanel } from "./finder/Hybrid";
import Inventory from "./finder/Inventory";
import { useLabels, navigation, money, cols, fmtDate } from "./finder/format";
import {
  Details,
  Query,
  Settings,
  Availability,
  Matches,
  Start,
} from "./finder/Forms";
import Live from "./finder/Live";
import "./finder/style.css";
import "./finder/live.css";

const icons = [
  FiGrid,
  FiSearch,
  FiList,
  FiStar,
  FiHome,
  FiBriefcase,
  FiClock,
  FiSettings,
  FiBarChart2,
  FiActivity,
];
const createdAt = (r) => fmtDate(r.createdAt);
const status = (r) => <Tag value={r.status} />;
const dateCols = { createdAt, status };
const asResult = (record) => {
  const o = {
    ...record,
    analysis: { ...record.analysis, ...record.requirements },
  };
  return {
    ...o,
    language: o.detectedLanguage,
    opportunity: o._id.slice(0, 10),
    location: [o.analysis?.district, o.analysis?.city]
      .filter(Boolean)
      .join(", "),
    budget: [o.analysis?.budgetMin, o.analysis?.budgetMax]
      .filter((x) => x != null)
      .join(" – "),
    currency: o.analysis?.currency,
    rooms: o.analysis?.rooms,
    intent: o.analysis?.purchaseIntent,
    confidence: o.analysis?.confidence,
    duplicate: o.possibleDuplicate
      ? "Possible"
      : o.status === "Duplicate"
        ? "Yes"
        : "—",
  };
};
export default function LeadFinder() {
  const { activeAdmin, loading } = useAdmin();
  const {
    userDetails: { token },
  } = useContext(UserDetailContext);
  const [tab, setTab] = useState(() => window.location.hash === "#live" ? "live" : 0),
    [data, setData] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [dialog, open] = useState(null),
    [group, setGroup] = useState("All"),
    [scope, setScope] = useState(null),
    [country, setCountry] = useState("Turkey"),
    [sector, setSector] = useState("");
  const tr = useLabels();
  const request = useCallback(
    (action = "", body) =>
      api({
        url: "/discovery" + (action ? "/" + action : ""),
        method: action ? "post" : "get",
        headers: { Authorization: "Bearer " + token },
        data: body,
        timeout: 60000,
      }).then((r) => r.data),
    [token],
  );
  const refresh = useCallback(async () => {
    try {
      setData(await request());
      setError("");
    } catch (e) {
      setData(null);
      setError(e.response?.data?.message || "Could not load discovery data");
    }
  }, [request]);
  useEffect(() => {
    if (activeAdmin && token) refresh();
  }, [activeAdmin, token, refresh]);
  async function send(action, body = {}) {
    if (busy && action !== "stop" && action !== "pause") return;
    setBusy(true);
    try {
      const response = await request(action, body);
      if (action === "match") {
        open({ type: "Matching properties", items: response.matches });
        return;
      }
      open(null);
      const warning = response.warning || response.analysis?.warning;
      if (warning) toast.warning(warning);
      else
        toast.success(
          response.found != null
            ? response.found + " results · " + response.added + " new"
            : tr("Success"),
        );
      await refresh();
    } catch (e) {
      toast.error(e.response?.data?.message || "Request failed");
      if (
        e.response?.status === 403 ||
        [
          "run",
          "analyze",
          "reanalyze",
          "partner",
          "continue",
          "classify",
        ].includes(action)
      )
        await refresh();
    } finally {
      setBusy(false);
    }
  }
  if (!loading && !activeAdmin) return <Navigate to="/admin" replace />;
  if (error)
    return (
      <div className="lf lf-box">
        <p role="alert">{error}</p>
        <button onClick={refresh}>{tr("Refresh")}</button>
      </div>
    );
  if (loading || !data)
    return (
      <div className="lf" style={{ padding: "8vw" }}>
        <Skeleton height={70} />
        <Skeleton mt="xl" height={300} />
      </div>
    );
  const {
    pilot,
    cfg,
    queries,
    jobs,
    results,
    partners,
    settings,
    usage,
    account,
    metrics,
  } = data;
  const running = pilot.status === "Running";
  const canRun =
    running &&
    cfg.enabled &&
    metrics.today < cfg.daily &&
    usage.monthly < cfg.monthly &&
    metrics.searches < pilot.cap;
  const go = (i, ids = null) => {
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname + window.location.search + (i === "live" ? "#live" : ""),
    );
    setTab(i);
    setGroup("All");
    setScope(ids);
    open(null);
  };
  const showDetails = async (item) => {
    if (busy) return;
    setBusy(true);
    try {
      const detail = await request("details", { id: item._id });
      open({ type: "Details", item: { ...item, ...detail } });
    } catch {
      toast.error(tr("Could not load candidate"));
    } finally {
      setBusy(false);
    }
  };
  const find = (o) => send("match", { id: o._id });
  const queryRows = queries.map((q) => ({ ...q, rangeDays: q.range }));
  const history = (id) =>
    go(
      2,
      jobs.filter((j) => j.query === id).flatMap((j) => j.ids || []),
    );
  const run = (id, page = 0) =>
    window.confirm(
      "Use one search credit and classify eligible results within budget?",
    ) && send("run", { id, page });
  const period = (rows) => ({
    input: rows.reduce((n, r) => n + (r.input || 0), 0),
    output: rows.reduce((n, r) => n + (r.output || 0), 0),
    cost: money(rows.reduce((n, r) => n + r.amount, 0) / 1e9),
  });
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }),
    today = day.format(new Date());
  const item = dialog?.item;
  const panels = {
    "Search template": <Query item={item} data={data} send={send} />,
    "Start pilot": <Start data={data} send={send} />,
    "Verify availability": <Availability item={item} send={send} />,
    Details: <Details item={item} data={data} send={send} find={find} />,
    "Matching properties": <Matches items={dialog?.items} />,
  };
  return (
    <div className="lf lf-layout">
      <aside>
        <Link to="/admin">← HB Admin</Link>
        <h2>AI Lead Finder</h2>
        <nav>
          <button
            aria-current={tab === "live" ? "page" : undefined}
            onClick={() => go("live")}
          >
            <FiRadio />
            {tr("Live Buyer Discovery")}
          </button>
          {navigation.map((name, i) => {
            const Icon = icons[i];
            return (
              <button
                key={i}
                aria-current={tab === i ? "page" : undefined}
                onClick={() => go(i)}
              >
                <Icon />
                {tr(name)}
              </button>
            );
          })}
        </nav>
      </aside>
      <main>
        <div className="lf-row lf-top">
          <div>
            <small>HB Real Estate · Europe/Istanbul</small>
            <h1>{tr(tab === "live" ? "Live Buyer Discovery" : navigation[tab])}</h1>
          </div>
          {tab !== "live" && <div className="lf-row">
            <Tag value={pilot.status} />
            {busy ? (
              <Loader size="sm" />
            ) : (
              <button aria-label={tr("Refresh")} onClick={refresh}>
                <FiRefreshCw />
              </button>
            )}
            {pilot.status === "Idle" && (
              <button
                className="primary"
                onClick={() => open({ type: "Start pilot" })}
              >
                Start {cfg.days}-Day Pilot
              </button>
            )}
            {running && (
              <button onClick={() => send("pause")}>{tr("Pause")}</button>
            )}
            {pilot.status === "Paused" && (
              <button onClick={() => send("resume")}>{tr("Resume")}</button>
            )}
            {(running || pilot.status === "Paused") && (
              <button
                className="danger"
                onClick={() =>
                  window.confirm(
                    "Permanently stop this pilot? In-flight calls may finish.",
                  ) && send("stop")
                }
              >
                {tr("Emergency stop")}
              </button>
            )}
          </div>}
        </div>
        {tab === "live" ? (
          <Live data={data} request={request} refresh={refresh} />
        ) : <>
        <div className="lf-strip">
          <span>
            Today{" "}
            <b>
              {metrics.today} / {cfg.daily}
            </b>
          </span>
          <span>
            Pilot{" "}
            <b>
              {metrics.searches} / {pilot.cap ?? cfg.total}
            </b>
          </span>
          <span>
            AI{" "}
            <b>
              {money(usage.monthlyCost)} / {money(settings.budget)}
            </b>
          </span>
          <span>
            Schedule <b>{cfg.cron ? "Enabled" : "Off"}</b>
          </span>
          <span>
            Ends <b>{fmtDate(pilot.end)}</b>
          </span>
        </div>
        {usage.warnings.length > 0 && (
          <p role="alert" className="lf-budget">
            {tr("Budget warning")} · {usage.warnings.join("% · ")}% ·{" "}
            {money(usage.remaining)} {tr("remaining")}
          </p>
        )}
        <fieldset disabled={busy} key={tab}>
          {tab === 0 && <Overview data={data} />}
          {tab === 1 && (
            <>
              <div className="lf-row">
                <button
                  className="primary"
                  onClick={() => open({ type: "Search template" })}
                >
                  + {tr("New query")}
                </button>
                <button
                  disabled={!canRun}
                  onClick={() =>
                    window.confirm(
                      "Run remaining scheduled searches within today's allocation?",
                    ) && send("continue")
                  }
                >
                  {tr("Run daily allocation")}
                </button>
                <button
                  disabled={!running || !cfg.aiReady}
                  onClick={() => send("classify")}
                >
                  {tr("Process AI queue")}
                </button>
              </div>
              <p>
                Each page reserves one credit. Search date filters do not verify
                publication dates.
              </p>
              <Grid
                rows={queryRows}
                columns={cols(
                  "phrase language location source rangeDays enabled",
                )}
                actions={(q) => (
                  <>
                    <button
                      onClick={() => open({ type: "Search template", item: q })}
                    >
                      {tr("Edit")}
                    </button>
                    <button
                      disabled={
                        !canRun ||
                        !q.enabled ||
                        !settings.sources.includes(q.source)
                      }
                      onClick={() => run(q._id)}
                    >
                      {tr("Run")}
                    </button>
                    <button onClick={() => history(q._id)}>
                      {tr("Results")}
                    </button>
                  </>
                )}
              />
            </>
          )}
          {(tab === 2 || tab === 3) && (
            <>
              {scope && (
                <button onClick={() => setScope(null)}>
                  Clear search history filter
                </button>
              )}
              {tab === 2 && (
                <div className="lf-row">
                  {[
                    "All",
                    "Pending Advanced",
                    "Manual review",
                    "Owner Only",
                    "Low priority",
                  ].map((key) => (
                    <button
                      className={key === group ? "primary" : ""}
                      key={key}
                      onClick={() => setGroup(key)}
                    >
                      {tr(key)}
                    </button>
                  ))}
                </div>
              )}
              <Grid
                key={group}
                rows={results
                  .filter(
                    (o) =>
                      group === "All" ||
                      (group === "Manual review" && o.manualReview) ||
                      (group === "Owner Only" &&
                        o.classification === "OWNER_ONLY") ||
                      (group === "Pending Advanced" &&
                        o.queue === "advanced") ||
                      (group === "Low priority" &&
                        o.screening?.score < 50 &&
                        !o.queue &&
                        !o.excluded),
                  )
                  .filter(
                    (o) =>
                      (!scope || scope.includes(o._id)) &&
                      (tab === 2 || o.qualified),
                  )
                  .map(asResult)}
                columns={{
                  ...cols("opportunity source title"),
                  workflow: (o) => <Tag value={o.workflow} />,
                  ...cols("score priority classification confidence"),
                  original: (o) => (
                    <External url={o.url}>{tr("Original post")}</External>
                  ),
                  ...cols("description publishedAt"),
                  createdAt,
                  ...cols(
                    "language location budget currency rooms intent duplicate matchCount",
                  ),
                }}
                actions={(o) => (
                  <button
                    onClick={() =>
                      showDetails(results.find((r) => r._id === o._id))
                    }
                  >
                    {tr("Details")}
                  </button>
                )}
              />
            </>
          )}
          {tab === 4 && (
            <>
              <h3>Buyer requirements</h3>
              <Grid
                rows={results.filter((o) => o.qualified).map(asResult)}
                columns={cols(
                  "title location budget currency rooms matchCount",
                )}
                actions={(o) => (
                  <button onClick={() => find(o)}>{tr("Find matches")}</button>
                )}
              />
              <Inventory
                rows={data.properties}
                send={send}
                verify={(item) => open({ type: "Verify availability", item })}
              />
            </>
          )}
          {tab === 5 && (
            <>
              {scope && (
                <button onClick={() => setScope(null)}>
                  Clear search history filter
                </button>
              )}
              {settings.partners ? (
                <div className="lf-row">
                  <Field
                    name="Market"
                    value={country}
                    options={data.markets}
                    onChange={setCountry}
                  />
                  <Field
                    name="Business"
                    value={sector || data.sectors[0]}
                    options={data.sectors}
                    onChange={setSector}
                  />
                  <button
                    disabled={!canRun}
                    onClick={() =>
                      window.confirm("Use one shared search credit?") &&
                      send("partner", {
                        country,
                        sector: sector || data.sectors[0],
                      })
                    }
                  >
                    {tr("Run")}
                  </button>
                </div>
              ) : (
                <p>
                  Google Maps discovery is off. Enable in AI Settings after
                  checking source permissions.
                </p>
              )}
              <Grid
                rows={partners.filter((p) => !scope || scope.includes(p._id))}
                columns={{
                  ...cols("name category country address phone rating reviews"),
                  website: (p) => <External url={p.website}>Website</External>,
                  maps: (p) => <External url={p.maps}>Maps</External>,
                }}
                actions={(p) => (
                  <button
                    onClick={() =>
                      window.confirm("Delete this partner?") &&
                      send("deletePartner", { id: p._id })
                    }
                  >
                    Delete
                  </button>
                )}
              />
            </>
          )}
          {tab === 6 && (
            <Grid
              rows={jobs}
              columns={{
                ...dateCols,
                ...cols(
                  "phrase language page found added duplicates filtered actor message",
                ),
              }}
              actions={(j) => (
                <>
                  <button onClick={() => go(j.partner ? 5 : 2, j.ids || [])}>
                    {tr("Results")}
                  </button>
                  {j.query && j.page < 4 && j.status === "Complete" && (
                    <button
                      disabled={!canRun}
                      onClick={() => run(j.query, j.page + 1)}
                    >
                      Next page
                    </button>
                  )}
                </>
              )}
            />
          )}
          {(tab === 7 || tab === 8) && (
            <HybridPanel data={data} send={send} showDetails={showDetails} />
          )}
          {tab === 7 && <Settings key={data.version} data={data} send={send} />}
          {tab === 8 && (
            <>
              <div className="lf-box">
                <div className="lf-row">
                  <h3>SerpApi</h3>
                  <button className="primary" onClick={() => send("account")}>
                    {tr("Test Connection")}
                  </button>
                </div>
                <Facts
                  data={{
                    status: account?.status || "Not checked",
                    plan: account?.plan,
                    allowance: account?.allowance,
                    lastBalance: account?.remaining,
                    estimatedRemaining: metrics.remaining,
                    providerUsage: account?.used,
                    renewal: account?.renewal,
                    checked: fmtDate(account?.checkedAt),
                    daily: metrics.today + " / " + cfg.daily,
                    monthly: usage.monthly + " / " + cfg.monthly,
                  }}
                />
                <h3>{tr("AI usage")}</h3>
                {["Today", "Month"].map((k, i) => (
                  <div key={k}>
                    <h3>{tr(k)}</h3>
                    <Facts
                      data={period(
                        data.ai.filter((r) =>
                          day
                            .format(new Date(r.createdAt))
                            .startsWith(today.slice(0, i ? 7 : 10)),
                        ),
                      )}
                    />
                  </div>
                ))}
              </div>
              <Grid
                rows={data.ai.map((r) => ({ ...r, cost: r.amount / 1e9 }))}
                columns={{
                  ...dateCols,
                  ...cols(
                    "stage model input cached write output reasoning cost result",
                  ),
                }}
              />
            </>
          )}
          {tab === 9 && (
            <Grid
              rows={data.logs}
              columns={{ createdAt, ...cols("event actor target") }}
            />
          )}
        </fieldset>
        </>}
      </main>
      <Modal
        opened={!!dialog}
        onClose={() => !busy && open(null)}
        title={dialog?.type && tr(dialog.type)}
        size="lg"
        centered
      >
        <div className="lf">
          <fieldset disabled={busy}>
            {dialog && panels[dialog.type]}
            {busy && <Loader size="sm" />}
          </fieldset>
        </div>
      </Modal>
    </div>
  );
}
