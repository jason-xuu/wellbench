import React, { useMemo, useState } from "react";
import type { AnalysisSettings, PlateAnalysis, SampleResultRow } from "../lib/types";
import { fmtNum } from "./StandardCurveChart";

interface ResultsTableProps {
  analysis: PlateAnalysis;
  settings: AnalysisSettings;
  hoveredWellIds: Set<string>;
  onHoverSample: (row: SampleResultRow | null) => void;
  onHoverWellIds: (ids: string[]) => void;
  onSelectWells: (ids: Set<string>) => void;
}

function statusBadge(status: "PASS" | "WARN" | "FAIL") {
  if (status === "PASS") return <span className="badge badge-pass">✓ PASS</span>;
  if (status === "WARN") return <span className="badge badge-warn">▲ WARN</span>;
  return <span className="badge badge-fail">✕ FAIL</span>;
}

function rangeMicroBar(
  conc: number | null,
  lloq: number | null,
  uloq: number | null,
  status: SampleResultRow["rangeStatus"],
) {
  let pct = 50;
  let dotColor = "#009e73";
  if (status === "BELOW_LLOQ") {
    pct = 8;
    dotColor = "#e69f00";
  } else if (status === "ABOVE_ULOQ" || status === "OUT_OF_RANGE") {
    pct = 92;
    dotColor = "#d55e00";
  } else if (conc !== null && lloq !== null && uloq !== null && lloq > 0 && uloq > lloq && conc > 0) {
    const frac = (Math.log10(conc) - Math.log10(lloq)) / (Math.log10(uloq) - Math.log10(lloq));
    pct = 16 + Math.max(0, Math.min(1, frac)) * 68;
    dotColor = "#0072b2";
  }
  return (
    <span
      className="range-track"
      title={`Position relative to dynamic range (LLOQ ${fmtNum(lloq, 2)} .. ULOQ ${fmtNum(uloq, 2)})`}
    >
      <span className="range-safe-zone" />
      <span className="range-dot" style={{ left: `${pct.toFixed(0)}%`, background: dotColor }} />
    </span>
  );
}

function rangeBadge(status: SampleResultRow["rangeStatus"]) {
  switch (status) {
    case "OK":
      return <span className="badge badge-pass">In Range</span>;
    case "BELOW_LLOQ":
      return <span className="badge badge-warn">▲ &lt; LLOQ</span>;
    case "ABOVE_ULOQ":
      return <span className="badge badge-fail">✕ &gt; ULOQ</span>;
    default:
      return <span className="badge badge-fail">✕ Out of Fit</span>;
  }
}

export const ResultsTable: React.FC<ResultsTableProps> = ({
  analysis,
  settings,
  hoveredWellIds,
  onHoverSample,
  onHoverWellIds,
  onSelectWells,
}) => {
  const [tab, setTab] = useState<"samples" | "standards">("samples");
  const [filter, setFilter] = useState<"all" | "flagged" | "qc" | "unknown">("all");
  const [query, setQuery] = useState("");

  const filteredSamples = useMemo(() => {
    const q = query.trim().toLowerCase();
    return analysis.samples.filter((row) => {
      if (filter === "flagged" && row.qcStatus === "PASS") return false;
      if (filter === "qc" && row.role !== "qc") return false;
      if (filter === "unknown" && row.role !== "unknown") return false;
      if (q && !row.sampleId.toLowerCase().includes(q) && !row.wellIds.join(",").toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [analysis.samples, filter, query]);

  const flaggedCount = analysis.summary.samplesWarn + analysis.summary.samplesFail;

  return (
    <section className="panel">
      <div className="panel-header">
        <div className="table-toolbar" style={{ width: "100%" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span className="panel-title">Quantitation &amp; QC Table</span>
            <div className="segmented" role="tablist" aria-label="Results table view">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "samples"}
                className={tab === "samples" ? "active" : ""}
                onClick={() => setTab("samples")}
              >
                Unknowns &amp; QC ({analysis.samples.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "standards"}
                className={tab === "standards" ? "active" : ""}
                onClick={() => setTab("standards")}
              >
                Standards Recovery ({analysis.standards.length})
              </button>
            </div>
          </div>

          {tab === "samples" && (
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <div className="segmented">
                <button type="button" className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>
                  All
                </button>
                <button
                  type="button"
                  className={filter === "flagged" ? "active" : ""}
                  onClick={() => setFilter("flagged")}
                >
                  Flagged ({flaggedCount})
                </button>
                <button type="button" className={filter === "qc" ? "active" : ""} onClick={() => setFilter("qc")}>
                  QC
                </button>
                <button
                  type="button"
                  className={filter === "unknown" ? "active" : ""}
                  onClick={() => setFilter("unknown")}
                >
                  Unknowns
                </button>
              </div>
              <input
                type="search"
                placeholder="Filter sample or well..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                style={{
                  border: "1px solid var(--border-strong)",
                  borderRadius: 3,
                  padding: "3px 8px",
                  fontSize: 12,
                  width: 165,
                  background: "var(--panel)",
                }}
              />
            </div>
          )}
        </div>
      </div>

      <div className="table-scroll">
        {tab === "samples" ? (
          <table className="data-table">
            <thead>
              <tr>
                <th>Sample ID</th>
                <th>Role</th>
                <th>Wells</th>
                <th className="num">Mean ({settings.signalUnit})</th>
                <th className="num">%CV</th>
                <th className="num">Interp ({settings.concUnit})</th>
                <th className="num">Dil</th>
                <th className="num">Final ({settings.concUnit})</th>
                <th>Range</th>
                <th>QC</th>
                <th>Diagnostic Notes</th>
              </tr>
            </thead>
            <tbody>
              {filteredSamples.map((row) => {
                const isHighlighted = row.wellIds.some((id) => hoveredWellIds.has(id));
                return (
                  <tr
                    key={`${row.role}-${row.sampleId}`}
                    className={isHighlighted ? "highlighted" : ""}
                    style={{ cursor: "pointer" }}
                    onMouseEnter={() => {
                      onHoverSample(row);
                      onHoverWellIds(row.wellIds);
                    }}
                    onMouseLeave={() => {
                      onHoverSample(null);
                      onHoverWellIds([]);
                    }}
                    onClick={() => onSelectWells(new Set(row.wellIds))}
                  >
                    <td style={{ fontWeight: 600 }}>{row.sampleId}</td>
                    <td>
                      <span className={`badge ${row.role === "qc" ? "badge-accent" : "badge-neutral"}`}>
                        {row.role.toUpperCase()}
                      </span>
                    </td>
                    <td className="mono" style={{ fontSize: 11.5 }}>
                      {row.activeWellIds.join(", ")}
                      {row.excludedWellIds.length > 0 && (
                        <span style={{ color: "var(--fail)" }}> (excl: {row.excludedWellIds.join(",")})</span>
                      )}
                    </td>
                    <td className="num mono">{fmtNum(row.meanSignal, 4)}</td>
                    <td
                      className="num mono"
                      style={{
                        color:
                          row.cvPct !== null && row.cvPct > settings.cvThresholdPct
                            ? "var(--warn)"
                            : "var(--ink)",
                        fontWeight: row.cvPct !== null && row.cvPct > settings.cvThresholdPct ? 700 : 400,
                      }}
                    >
                      {row.cvPct !== null ? `${row.cvPct.toFixed(1)}%` : "-"}
                    </td>
                    <td className="num mono">{fmtNum(row.interpolatedConc, 3)}</td>
                    <td className="num mono">{row.dilution}x</td>
                    <td className="num mono" style={{ fontWeight: 600 }}>
                      {fmtNum(row.finalConc, 3)}
                    </td>
                    <td>
                      <div className="range-bar-wrap">
                        {rangeMicroBar(
                          row.interpolatedConc,
                          analysis.limits.lloq,
                          analysis.limits.uloq,
                          row.rangeStatus,
                        )}
                        {rangeBadge(row.rangeStatus)}
                      </div>
                    </td>
                    <td>{statusBadge(row.qcStatus)}</td>
                    <td className="flag-text">
                      {row.flags.length > 0
                        ? row.flags.join("; ")
                        : row.qcRecoveryPct !== null
                          ? `Recovery ${row.qcRecoveryPct.toFixed(1)}%`
                          : "OK"}
                    </td>
                  </tr>
                );
              })}
              {filteredSamples.length === 0 && (
                <tr>
                  <td colSpan={11} style={{ textAlign: "center", padding: 20, color: "var(--ink-subtle)" }}>
                    No matching samples.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Standard</th>
                <th>Wells</th>
                <th className="num">Nominal ({settings.concUnit})</th>
                <th className="num">Mean ({settings.signalUnit})</th>
                <th className="num">Predicted</th>
                <th className="num">%CV</th>
                <th className="num">Back-Calc ({settings.concUnit})</th>
                <th className="num">% Recovery</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {analysis.standards.map((s) => {
                const isHighlighted = s.wellIds.some((id) => hoveredWellIds.has(id));
                return (
                  <tr
                    key={s.levelId + s.nominalConc}
                    className={isHighlighted ? "highlighted" : ""}
                    style={{ cursor: "pointer" }}
                    onMouseEnter={() => onHoverWellIds(s.wellIds)}
                    onMouseLeave={() => onHoverWellIds([])}
                    onClick={() => onSelectWells(new Set(s.wellIds))}
                  >
                    <td style={{ fontWeight: 600 }}>{s.levelId}</td>
                    <td className="mono" style={{ fontSize: 11.5 }}>
                      {s.activeWellIds.join(", ")}
                      {s.excludedWellIds.length > 0 && (
                        <span style={{ color: "var(--fail)" }}> (excl: {s.excludedWellIds.join(",")})</span>
                      )}
                    </td>
                    <td className="num mono">{fmtNum(s.nominalConc, 4)}</td>
                    <td className="num mono">{fmtNum(s.meanSignal, 4)}</td>
                    <td className="num mono">{fmtNum(s.predictedSignal, 4)}</td>
                    <td
                      className="num mono"
                      style={{
                        color: !s.passCv ? "var(--warn)" : "var(--ink)",
                        fontWeight: !s.passCv ? 700 : 400,
                      }}
                    >
                      {s.cvPct !== null ? `${s.cvPct.toFixed(1)}%` : "-"}
                    </td>
                    <td className="num mono">{fmtNum(s.backCalcConc, 3)}</td>
                    <td
                      className="num mono"
                      style={{
                        color: !s.passRecovery ? "var(--fail)" : "var(--pass)",
                        fontWeight: 600,
                      }}
                    >
                      {s.recoveryPct !== null ? `${s.recoveryPct.toFixed(1)}%` : "-"}
                    </td>
                    <td>{statusBadge(s.status)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
};
