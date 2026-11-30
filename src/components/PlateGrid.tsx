import React, { useMemo, useRef } from "react";
import { COLORMAPS, colormapGradientCss, sampleColormap, type ColormapId } from "../lib/colormaps";
import type { PlateViewMode, WellData, WellRole } from "../lib/types";

const ROWS = ["A", "B", "C", "D", "E", "F", "G", "H"];
const COLS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

interface PlateGridProps {
  wells: WellData[];
  viewMode: PlateViewMode;
  colormap: ColormapId;
  onColormapChange: (id: ColormapId) => void;
  selectedIds: Set<string>;
  hoveredWellIds: Set<string>;
  wellFlags: Record<string, "PASS" | "WARN" | "FAIL" | "EXCLUDED" | "NONE">;
  onSelectChange: (ids: Set<string>) => void;
  onHoverWell: (well: WellData | null) => void;
}

// Okabe-Ito (2008) CVD-safe categorical role colors
function roleColors(role: WellRole): { bg: string; fg: string; border: string } {
  switch (role) {
    case "standard":
      return { bg: "#E8F3FA", fg: "#005385", border: "#0072B2" };
    case "blank":
      return { bg: "#ECEFF3", fg: "#465362", border: "#8A98A8" };
    case "qc":
      return { bg: "#F9EFF5", fg: "#75335B", border: "#CC79A7" };
    case "unknown":
      return { bg: "#FFFFFF", fg: "#16202B", border: "#98A7B6" };
    default:
      return { bg: "#F6F8FA", fg: "#9AA7B5", border: "#D5DDE5" };
  }
}

// Okabe-Ito (2008) CVD-safe semantic QC colors
function qcColors(flag: "PASS" | "WARN" | "FAIL" | "EXCLUDED" | "NONE"): {
  bg: string;
  fg: string;
  border: string;
} {
  switch (flag) {
    case "PASS":
      return { bg: "#E6F6F0", fg: "#00694C", border: "#009E73" };
    case "WARN":
      return { bg: "#FEF6E4", fg: "#825200", border: "#E69F00" };
    case "FAIL":
      return { bg: "#FDF0E8", fg: "#9A3C00", border: "#D55E00" };
    case "EXCLUDED":
      return { bg: "#E9EEF2", fg: "#5C6A78", border: "#7C8B99" };
    default:
      return { bg: "#F6F8FA", fg: "#9AA7B5", border: "#D5DDE5" };
  }
}

function formatSignalShort(v: number | null): string {
  if (v === null) return "";
  if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(1)}k`;
  if (Math.abs(v) >= 100) return v.toFixed(0);
  return v.toFixed(2);
}

export const PlateGrid: React.FC<PlateGridProps> = ({
  wells,
  viewMode,
  colormap,
  onColormapChange,
  selectedIds,
  hoveredWellIds,
  wellFlags,
  onSelectChange,
  onHoverWell,
}) => {
  const dragStartRef = useRef<{ row: number; col: number } | null>(null);

  const { minSig, maxSig } = useMemo(() => {
    const vals = wells.map((w) => w.signal).filter((v): v is number => v !== null && Number.isFinite(v));
    if (vals.length === 0) return { minSig: 0, maxSig: 1 };
    return { minSig: Math.min(...vals), maxSig: Math.max(...vals) };
  }, [wells]);

  const span = Math.max(maxSig - minSig, 1e-6);

  const selectRect = (r1: number, c1: number, r2: number, c2: number) => {
    const rMin = Math.min(r1, r2);
    const rMax = Math.max(r1, r2);
    const cMin = Math.min(c1, c2);
    const cMax = Math.max(c1, c2);
    const next = new Set<string>();
    for (let r = rMin; r <= rMax; r++) {
      for (let c = cMin; c <= cMax; c++) {
        next.add(`${ROWS[r]}${c + 1}`);
      }
    }
    onSelectChange(next);
  };

  const handleWellPointerDown = (w: WellData, e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey) {
      const next = new Set(selectedIds);
      if (next.has(w.id)) next.delete(w.id);
      else next.add(w.id);
      onSelectChange(next);
      return;
    }
    dragStartRef.current = { row: w.row, col: w.col };
    onSelectChange(new Set([w.id]));
  };

  const handleWellPointerEnter = (w: WellData) => {
    onHoverWell(w);
    if (dragStartRef.current) {
      selectRect(dragStartRef.current.row, dragStartRef.current.col, w.row, w.col);
    }
  };

  const handlePointerUp = () => {
    dragStartRef.current = null;
  };

  const selectRow = (rowIdx: number) => {
    const next = new Set<string>();
    for (let c = 0; c < 12; c++) next.add(`${ROWS[rowIdx]}${c + 1}`);
    onSelectChange(next);
  };

  const selectCol = (colIdx: number) => {
    const next = new Set<string>();
    for (let r = 0; r < 8; r++) next.add(`${ROWS[r]}${colIdx + 1}`);
    onSelectChange(next);
  };

  return (
    <div
      onMouseUp={handlePointerUp}
      onMouseLeave={() => {
        dragStartRef.current = null;
        onHoverWell(null);
      }}
    >
      <div className="plate-chassis">
        <div className="plate-grid" role="grid" aria-label="96-well microplate map">
          <button
            type="button"
            className="rail-btn"
            title="Select all 96 wells"
            onClick={() => onSelectChange(new Set(wells.map((w) => w.id)))}
          >
            96
          </button>
          {COLS.map((c, idx) => (
            <button
              type="button"
              key={c}
              className="rail-btn"
              title={`Select column ${c}`}
              onClick={() => selectCol(idx)}
            >
              {c}
            </button>
          ))}

          {ROWS.map((rowLabel, rIdx) => (
            <React.Fragment key={rowLabel}>
              <button
                type="button"
                className="rail-btn"
                title={`Select row ${rowLabel}`}
                onClick={() => selectRow(rIdx)}
              >
                {rowLabel}
              </button>
              {COLS.map((_, cIdx) => {
                const w = wells[rIdx * 12 + cIdx];
                const flag = wellFlags[w.id] ?? "NONE";
                const styleObj =
                  viewMode === "heatmap"
                    ? w.signal !== null
                      ? sampleColormap(colormap, (w.signal - minSig) / span)
                      : roleColors("empty")
                    : viewMode === "qc"
                      ? qcColors(flag)
                      : roleColors(w.role);

                const isSelected = selectedIds.has(w.id);
                const isLinked = hoveredWellIds.has(w.id);
                const showAnomalyPip = viewMode === "heatmap" && !w.excluded && (flag === "WARN" || flag === "FAIL");

                const titleParts = [
                  `${w.id} (${w.role})`,
                  w.sampleId ? `Sample: ${w.sampleId}` : "",
                  w.signal !== null ? `Signal: ${w.signal}` : "No signal",
                  w.concentration !== null ? `Nominal: ${w.concentration}` : "",
                  w.dilution !== 1 ? `Dilution: ${w.dilution}x` : "",
                  w.excluded ? "EXCLUDED" : flag !== "NONE" ? `QC: ${flag}` : "",
                ]
                  .filter(Boolean)
                  .join(" | ");

                return (
                  <button
                    type="button"
                    key={w.id}
                    className={`well${isSelected ? " selected" : ""}${isLinked ? " linked" : ""}${w.excluded ? " excluded" : ""}`}
                    style={{
                      backgroundColor: styleObj.bg,
                      color: styleObj.fg,
                      borderColor: styleObj.border,
                    }}
                    title={titleParts}
                    aria-label={titleParts}
                    onMouseDown={(e) => handleWellPointerDown(w, e)}
                    onMouseEnter={() => handleWellPointerEnter(w)}
                  >
                    <span className="well-val">{formatSignalShort(w.signal)}</span>
                    {viewMode !== "heatmap" && w.role !== "empty" && (
                      <span className="well-tag">
                        {viewMode === "qc"
                          ? flag === "PASS"
                            ? "OK"
                            : flag === "WARN"
                              ? "!"
                              : flag === "FAIL"
                                ? "X"
                                : "EX"
                          : w.role === "standard" && w.concentration !== null
                            ? w.concentration
                            : w.sampleId || w.role[0].toUpperCase()}
                      </span>
                    )}
                    {showAnomalyPip && (
                      <span
                        className={`well-pip ${flag === "FAIL" ? "fail" : "warn"}`}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </React.Fragment>
          ))}
        </div>
      </div>

      <div className="plate-legend">
        {viewMode === "heatmap" && (
          <>
            <div className="heatmap-ramp">
              <span>{formatSignalShort(minSig)}</span>
              <span className="heatmap-bar" style={{ background: colormapGradientCss(colormap) }} />
              <span>{formatSignalShort(maxSig)}</span>
              <span className="legend-chip" style={{ marginLeft: 6, fontFamily: "var(--font-sans)" }}>
                <span className="legend-dot" style={{ background: "#E69F00", borderColor: "#FFFFFF" }} />
                Warn
              </span>
              <span className="legend-chip" style={{ fontFamily: "var(--font-sans)" }}>
                <span className="legend-dot" style={{ background: "#D55E00", borderColor: "#FFFFFF" }} />
                Fail
              </span>
            </div>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <label htmlFor="cmap-select" style={{ fontSize: 11, color: "var(--ink-subtle)" }}>
                Scale
              </label>
              <select
                id="cmap-select"
                value={colormap}
                onChange={(e) => onColormapChange(e.target.value as ColormapId)}
                title={COLORMAPS[colormap].citation}
                style={{
                  border: "1px solid var(--border-strong)",
                  borderRadius: 3,
                  padding: "2px 6px",
                  fontSize: 11.5,
                  background: "var(--panel)",
                }}
              >
                {(Object.keys(COLORMAPS) as ColormapId[]).map((id) => (
                  <option key={id} value={id}>
                    {COLORMAPS[id].label}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        {viewMode === "roles" && (
          <div className="legend-items">
            <span className="legend-chip">
              <span className="legend-dot" style={{ background: "#E8F3FA", borderColor: "#0072B2" }} />
              Standard
            </span>
            <span className="legend-chip">
              <span className="legend-dot" style={{ background: "#ECEFF3", borderColor: "#8A98A8" }} />
              Blank
            </span>
            <span className="legend-chip">
              <span className="legend-dot" style={{ background: "#F9EFF5", borderColor: "#CC79A7" }} />
              QC Control
            </span>
            <span className="legend-chip">
              <span className="legend-dot" style={{ background: "#FFFFFF", borderColor: "#98A7B6" }} />
              Unknown
            </span>
          </div>
        )}
        {viewMode === "qc" && (
          <div className="legend-items">
            <span className="legend-chip">
              <span className="legend-dot" style={{ background: "#E6F6F0", borderColor: "#009E73" }} />
              OK Pass
            </span>
            <span className="legend-chip">
              <span className="legend-dot" style={{ background: "#FEF6E4", borderColor: "#E69F00" }} />
              ! Warn (CV / &lt;LLOQ)
            </span>
            <span className="legend-chip">
              <span className="legend-dot" style={{ background: "#FDF0E8", borderColor: "#D55E00" }} />
              X Fail (Recovery / &gt;ULOQ)
            </span>
            <span className="legend-chip">
              <span className="legend-dot" style={{ background: "#E9EEF2", borderColor: "#7C8B99" }} />
              EX Excluded
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
