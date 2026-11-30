import React, { useMemo, useRef } from "react";
import type { PlateViewMode, WellData, WellRole } from "../lib/types";

const ROWS = ["A", "B", "C", "D", "E", "F", "G", "H"];
const COLS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

interface PlateGridProps {
  wells: WellData[];
  viewMode: PlateViewMode;
  selectedIds: Set<string>;
  hoveredWellIds: Set<string>;
  wellFlags: Record<string, "PASS" | "WARN" | "FAIL" | "EXCLUDED" | "NONE">;
  onSelectChange: (ids: Set<string>) => void;
  onHoverWell: (well: WellData | null) => void;
}

function heatmapColor(t: number): { bg: string; fg: string; border: string } {
  const c = Math.max(0, Math.min(1, t));
  // Perceptually ordered clinical teal ramp: #f3f7f6 -> #9fd2cf -> #2a8d8a -> #093d3f
  const stops: [number, number, number][] = [
    [243, 247, 246],
    [159, 210, 207],
    [42, 141, 138],
    [9, 61, 63],
  ];
  const scaled = c * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const r = Math.round(stops[idx][0] + frac * (stops[idx + 1][0] - stops[idx][0]));
  const g = Math.round(stops[idx][1] + frac * (stops[idx + 1][1] - stops[idx][1]));
  const b = Math.round(stops[idx][2] + frac * (stops[idx + 1][2] - stops[idx][2]));
  const fg = c > 0.55 ? "#ffffff" : "#101a17";
  const border = c > 0.55 ? "#062c2e" : "#9eb3ab";
  return { bg: `rgb(${r},${g},${b})`, fg, border };
}

function roleColors(role: WellRole): { bg: string; fg: string; border: string } {
  switch (role) {
    case "standard":
      return { bg: "#dff1ef", fg: "#074b4b", border: "#0b6b6b" };
    case "blank":
      return { bg: "#eceff0", fg: "#465350", border: "#8e9c98" };
    case "qc":
      return { bg: "#e7eef8", fg: "#18467a", border: "#3b71b2" };
    case "unknown":
      return { bg: "#ffffff", fg: "#18211e", border: "#98aaa2" };
    default:
      return { bg: "#f6f8f7", fg: "#9aa8a3", border: "#d6deda" };
  }
}

function qcColors(flag: "PASS" | "WARN" | "FAIL" | "EXCLUDED" | "NONE"): {
  bg: string;
  fg: string;
  border: string;
} {
  switch (flag) {
    case "PASS":
      return { bg: "#e8f5ee", fg: "#145c3a", border: "#2a9160" };
    case "WARN":
      return { bg: "#fdf2e3", fg: "#8f4e04", border: "#d1841d" };
    case "FAIL":
      return { bg: "#fcebeb", fg: "#9a2115", border: "#c73829" };
    case "EXCLUDED":
      return { bg: "#e8ecea", fg: "#5d6a65", border: "#7c8a85" };
    default:
      return { bg: "#f6f8f7", fg: "#9aa8a3", border: "#d6deda" };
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
    <div onMouseUp={handlePointerUp} onMouseLeave={() => { dragStartRef.current = null; onHoverWell(null); }}>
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
                      ? heatmapColor((w.signal - minSig) / span)
                      : roleColors("empty")
                    : viewMode === "qc"
                      ? qcColors(flag)
                      : roleColors(w.role);

                const isSelected = selectedIds.has(w.id);
                const isLinked = hoveredWellIds.has(w.id);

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
                        {w.role === "standard" && w.concentration !== null
                          ? w.concentration
                          : w.sampleId || w.role[0].toUpperCase()}
                      </span>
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
          <div className="heatmap-ramp">
            <span>{formatSignalShort(minSig)}</span>
            <span className="heatmap-bar" />
            <span>{formatSignalShort(maxSig)}</span>
            <span style={{ color: "var(--ink-subtle)", fontFamily: "var(--font-sans)" }}>
              Click or drag wells to edit or exclude outliers
            </span>
          </div>
        )}
        {viewMode === "roles" && (
          <div className="legend-items">
            <span className="legend-chip"><span className="legend-dot" style={{ background: "#dff1ef", borderColor: "#0b6b6b" }} />Standard</span>
            <span className="legend-chip"><span className="legend-dot" style={{ background: "#eceff0", borderColor: "#8e9c98" }} />Blank</span>
            <span className="legend-chip"><span className="legend-dot" style={{ background: "#e7eef8", borderColor: "#3b71b2" }} />QC Control</span>
            <span className="legend-chip"><span className="legend-dot" style={{ background: "#ffffff", borderColor: "#98aaa2" }} />Unknown</span>
          </div>
        )}
        {viewMode === "qc" && (
          <div className="legend-items">
            <span className="legend-chip"><span className="legend-dot" style={{ background: "#e8f5ee", borderColor: "#2a9160" }} />Pass</span>
            <span className="legend-chip"><span className="legend-dot" style={{ background: "#fdf2e3", borderColor: "#d1841d" }} />Warn (CV / &lt;LLOQ)</span>
            <span className="legend-chip"><span className="legend-dot" style={{ background: "#fcebeb", borderColor: "#c73829" }} />Fail (Recovery / &gt;ULOQ)</span>
            <span className="legend-chip"><span className="legend-dot" style={{ background: "#e8ecea", borderColor: "#7c8a85" }} />Excluded</span>
          </div>
        )}
      </div>
    </div>
  );
};
