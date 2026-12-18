import { useState } from "react";
import { Pagination, Badge } from "@mantine/core";
import { useLabels, show, label, money } from "./format";
import {
  BarChart,
  Bar,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export function Tag({ value }) {
  const tr = useLabels();
  return (
    <Badge
      variant="light"
      color={
        [
          "Verified",
          "Running",
          "Complete",
          "Available",
          "Connected",
          "High Priority",
        ].includes(value)
          ? "teal"
          : [
                "Rejected",
                "Failed",
                "Stopped",
                "Expired",
                "Unavailable",
                "Missing information",
              ].includes(value)
            ? "red"
            : "blue"
      }
    >
      {tr(value || "Unknown")}
    </Badge>
  );
}
export function External({ url, children }) {
  return /^https?:\/\//i.test(url) ? (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
    >
      {children} ↗
    </a>
  ) : (
    "—"
  );
}
export function Facts({ data }) {
  const tr = useLabels();
  return (
    <dl className="lf-facts">
      {Object.entries(data).map(([k, v]) => (
        <div key={k}>
          <dt>{tr(label(k))}</dt>
          <dd>
            {typeof v === "boolean"
              ? tr(show(v))
              : k === "classification" && v
                ? tr(label(v.toLowerCase().replaceAll("_", " ")))
                : show(v)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
export function Field({
  name,
  value,
  onChange,
  options,
  type = "text",
  ...rest
}) {
  const tr = useLabels();
  const args = {
    value: value ?? "",
    onChange: (e) =>
      onChange(
        type === "number" && e.target.value !== ""
          ? Number(e.target.value)
          : e.target.value,
      ),
    ...rest,
  };
  return (
    <label>
      {tr(name)}
      {options ? (
        <select {...args}>
          {options.map((opt) => (
            <option key={opt.value ?? opt} value={opt.value ?? opt}>
              {opt.label ?? opt}
            </option>
          ))}
        </select>
      ) : (
        <input type={type} {...args} />
      )}
    </label>
  );
}
export function Check({ name, value, onChange }) {
  const tr = useLabels();
  return (
    <label className="lf-check">
      <input
        type="checkbox"
        checked={!!value}
        onChange={(e) => onChange(e.target.checked)}
      />
      {tr(name)}
    </label>
  );
}
export function Grid({ rows, columns, actions }) {
  const [filter, setFilter] = useState(""),
    [sort, setSort] = useState(""),
    [desc, setDesc] = useState(false),
    [page, setPage] = useState(1);
  const tr = useLabels();
  const cols = Object.entries(columns);
  const list = rows.filter(
    (row) =>
      !filter ||
      JSON.stringify(row).toLowerCase().includes(filter.toLowerCase()),
  );
  if (sort)
    list.sort(
      (a, b) =>
        show(a[sort]).localeCompare(show(b[sort]), undefined, {
          numeric: true,
        }) * (desc ? -1 : 1),
    );
  const total = Math.max(Math.ceil(list.length / 10), 1),
    current = Math.min(total, page);
  return (
    <div className="lf-box">
      <div className="lf-row">
        <input
          aria-label={tr("Search")}
          placeholder={tr("Search") + "…"}
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setPage(1);
          }}
        />
        <small>
          {list.length} / {rows.length}
        </small>
      </div>
      <div className="lf-scroll">
        <table>
          <thead>
            <tr>
              {actions && <th />}
              {cols.map(([k]) => (
                <th key={k}>
                  <button
                    onClick={() => {
                      setDesc(sort === k && !desc);
                      setSort(k);
                      setPage(1);
                    }}
                  >
                    {tr(label(k))} {sort === k ? (desc ? "↓" : "↑") : "↕"}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.slice((current - 1) * 10, current * 10).map((r, i) => (
              <tr key={r._id || r.id || i}>
                {actions && (
                  <td>
                    <div className="lf-row">{actions(r)}</div>
                  </td>
                )}
                {cols.map(([k, render]) => (
                  <td key={k}>{render ? render(r) : show(r[k])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!list.length ? (
        <p className="lf-empty">{tr("No records")}</p>
      ) : (
        <Pagination
          total={total}
          value={current}
          onChange={setPage}
          size="sm"
        />
      )}
    </div>
  );
}

export function Overview({ data }) {
  const { jobs, results, metrics } = data;
  const tr = useLabels();
  const buyers = jobs.filter((j) => !j.partner && j.status === "Complete");
  const group = (rows, key, count = () => 1) => {
    const totals = new Map();
    rows.forEach((row) => {
      const k = key(row) || "Unknown";
      totals.set(k, (totals.get(k) || 0) + count(row));
    });
    return [...totals].map(([name, value]) => ({ name, value }));
  };
  const daily = group(
    buyers,
    (j) => j.day,
    (j) => j.found,
  ).reverse();
  const charts = [
    ["Daily discovered results", daily],
    [
      "Qualified by source",
      group(
        results.filter((r) => r.qualified),
        (r) => r.source,
      ),
    ],
    ["Language", group(results, (r) => r.language)],
    [
      "Location",
      group(
        results,
        (r) =>
          r.requirements?.district ||
          r.analysis?.district ||
          r.requirements?.city ||
          r.analysis?.city,
      ),
    ],
    [
      "New results per search",
      daily.map(({ name }) => {
        const rows = buyers.filter((j) => j.day === name);
        return {
          name,
          value: +(
            rows.reduce((sum, j) => sum + j.added, 0) / rows.length
          ).toFixed(2),
        };
      }),
    ],
    ["Classification", group(results, (r) => r.classification)],
  ];
  return (
    <>
      <div className="lf-metrics">
        {Object.entries(metrics).map(([k, v]) => (
          <section key={k}>
            <small>{tr(label(k))}</small>
            <strong>{k === "aiCost" ? money(v) : show(v)}</strong>
          </section>
        ))}
      </div>
      <div className="lf-charts">
        {charts.map(([name, rows], i) => (
          <section key={name}>
            <h3>{tr(name)}</h3>
            {rows.length ? (
              <ResponsiveContainer width="100%" height={210}>
                <BarChart data={rows}>
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 10 }}
                    tickFormatter={(s) =>
                      s.length > 12 ? s.slice(0, 10) + "…" : s
                    }
                  />
                  <YAxis width={35} allowDecimals={i === 4} />
                  <Tooltip />
                  <Bar
                    dataKey="value"
                    fill={i % 2 ? "#10877b" : "#3064bc"}
                    radius={[5, 5, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="lf-empty">{tr("No records")}</p>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
