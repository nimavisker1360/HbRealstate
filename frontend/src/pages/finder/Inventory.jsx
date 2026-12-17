import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Field, Grid, Tag } from "./Ui";
import { fmtDate, label, useLabels } from "./format";

const scopes = {
  "Public listings": (p) => p.published,
  "Explicitly published": (p) => p.publication === "Published",
  "Public by default": (p) => p.publication === "Public by default",
  Drafts: (p) => p.publication === "Draft",
  "All records": () => true,
};
const filters = {
  All: () => true,
  Complete: (p) => p.quality === "Complete",
  "Missing information": (p) => p.quality === "Missing information",
  "Missing price": (p) => p.missingPrice,
  "Awaiting confirmation": (p) => p.availability === "Awaiting confirmation",
  Available: (p) => p.availability === "Available",
  Expired: (p) => p.availability === "Expired",
  Unavailable: (p) => p.availability === "Unavailable",
};

function Price({ row }) {
  return (
    <>
      {row.price
        ? row.price.toLocaleString() +
          " " +
          (row.currency || "Unknown currency")
        : "Unknown"}
      {row.options.length > 0 && (
        <details>
          <summary>Units & offers ({row.options.length})</summary>
          {row.options.map((o, index) => (
            <p key={index}>
              {[o.source, o.label, o.area && o.area + " m²"]
                .filter(Boolean)
                .join(" · ")}
              <br />
              {Object.entries(o.prices)
                .map(([code, n]) => n.toLocaleString() + " " + code)
                .join(" / ") || "Unknown price"}
            </p>
          ))}
        </details>
      )}
    </>
  );
}

export default function Inventory({ rows, send, verify }) {
  const tr = useLabels();
  const { i18n } = useTranslation();
  const lang = i18n.language?.split("-")[0];
  const [scope, setScope] = useState("Public listings");
  const [filter, setFilter] = useState("All");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const items = rows.filter(scopes[scope]).map((row) => ({
    ...row,
    displayTitle: row.titles[lang] || row.title,
    availability:
      row.available && Date.parse(row.expires) <= now
        ? "Expired"
        : row.availability,
  }));
  return (
    <section className="lf-inventory">
      <h3>Property inventory</h3>
      <p>
        Complete covers core listing fields. Neighborhood and building age are
        optional. Rooms are optional for land, offices and commercial listings.
        Missing price means the listing price is absent, zero or invalid. Unit
        and offer prices are separate.
      </p>
      <p>
        Public by default means the website shows a legacy record without a
        publication flag. Only public sales with current manual confirmation and
        a known price in the requested currency can match.
      </p>
      <Field
        name="Publication"
        options={Object.keys(scopes).map((key) => ({
          value: key,
          label: tr(key) + " (" + rows.filter(scopes[key]).length + ")",
        }))}
        value={scope}
        onChange={(value) => {
          setScope(value);
          setFilter("All");
        }}
      />
      <div className="lf-row" role="group" aria-label="Inventory filters">
        {Object.entries(filters).map(([key, predicate]) => (
          <button
            key={key}
            aria-pressed={filter === key}
            className={filter === key ? "primary" : ""}
            onClick={() => setFilter(key)}
          >
            {tr(key)} ({items.filter(predicate).length})
          </button>
        ))}
      </div>
      <Grid
        key={scope + filter}
        rows={items.filter(filters[filter])}
        columns={{
          displayTitle: (p) => (
            <>
              {p.image && (
                <img
                  loading="lazy"
                  src={p.image}
                  referrerPolicy="no-referrer"
                  alt=""
                />
              )}
              {p.published && p.url ? (
                <Link to={p.url} dir="auto">
                  {p.displayTitle || "Missing title"} ↗
                </Link>
              ) : (
                <strong dir="auto">{p.displayTitle || "Missing title"}</strong>
              )}
              <small>{p.id}</small>
              <small>
                {p.publication} · {p.transaction || "Unknown transaction"}
              </small>
            </>
          ),
          quality: (p) => (
            <>
              <Tag value={p.quality} />
              {!!p.missingFields.length && (
                <small>
                  Missing {p.missingFields.map((k) => tr(label(k))).join(", ")}
                </small>
              )}
              {p.missingPrice && (
                <small>Listing price is zero, missing or invalid.</small>
              )}
              {!p.rooms && p.missingFields.includes("rooms") && (
                <small>No explicit room layout.</small>
              )}
            </>
          ),
          availability: (p) => (
            <>
              <Tag value={p.availability} />
              {p.expires && (
                <small>Confirmation deadline {fmtDate(p.expires)}</small>
              )}
              {p.availability === "Expired" && (
                <small>
                  Time elapsed or listing changed. Recheck with consultant.
                </small>
              )}
              {p.availability === "Unavailable" && (
                <small>Marked sold or unavailable.</small>
              )}
              {!p.canConfirm && p.availability !== "Unavailable" && (
                <small>Check listing update date.</small>
              )}
            </>
          ),
          price: (p) => <Price row={p} />,
          city: (p) => (
            <>
              {[p.city, p.country].filter(Boolean).join(", ") || "Unknown"}
              <small>
                District {p.district || "unknown"}{" "}
                {p.districtFromAddress && "(address)"}
              </small>
              <small>Neighborhood {p.neighborhood || "unknown"}</small>
            </>
          ),
          type: (p) => (
            <>
              {p.project && "Project · "}
              {p.type || "Unknown"}
              {p.category && p.type !== p.category && (
                <small>Listed as {p.category}</small>
              )}
            </>
          ),
          rooms: (p) => (
            <>
              {p.rooms || (p.missingFields.includes("rooms") ? "Unknown" : "—")}
              {p.bedrooms && <small>{p.bedrooms} bedrooms</small>}
            </>
          ),
          areaMin: (p) => (
            <>
              {p.areaMin
                ? (p.areaMax === p.areaMin
                    ? p.areaMin
                    : p.areaMin + "–" + p.areaMax) + " m²"
                : "Unknown"}
              {p.type !== "land" && (
                <small>
                  Building age{" "}
                  {p.buildingAge == null ? "unknown" : p.buildingAge + " yr"}
                </small>
              )}
            </>
          ),
        }}
        actions={(p) => (
          <>
            {p.id && (
              <Link
                to={"/admin?editProperty=" + encodeURIComponent(p.id)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {tr("Edit Property")}
              </Link>
            )}
            {p.availability === "Available" ? (
              <button
                className="danger"
                onClick={() =>
                  send("availability", { id: p.id, available: false })
                }
              >
                Withdraw
              </button>
            ) : (
              p.canConfirm && (
                <button onClick={() => verify(p)}>{tr("Verify")}</button>
              )
            )}
          </>
        )}
      />
    </section>
  );
}
