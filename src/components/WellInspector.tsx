import React, { useEffect, useState } from "react";
import type { WellData, WellRole } from "../lib/types";

interface WellInspectorProps {
  selectedWells: WellData[];
  concUnit: string;
  onUpdateWells: (ids: string[], patch: Partial<WellData>) => void;
  onResetExclusions: () => void;
  excludedCount: number;
}

export const WellInspector: React.FC<WellInspectorProps> = ({
  selectedWells,
  concUnit,
  onUpdateWells,
  onResetExclusions,
  excludedCount,
}) => {
  const first = selectedWells[0];
  const [role, setRole] = useState<WellRole>(first?.role ?? "unknown");
  const [sampleId, setSampleId] = useState<string>(first?.sampleId ?? "");
  const [concText, setConcText] = useState<string>(
    first?.concentration !== null && first?.concentration !== undefined ? String(first.concentration) : "",
  );
  const [dilText, setDilText] = useState<string>(first ? String(first.dilution) : "1");

  useEffect(() => {
    if (!first) return;
    setRole(first.role);
    setSampleId(first.sampleId);
    setConcText(first.concentration !== null ? String(first.concentration) : "");
    setDilText(String(first.dilution));
  }, [first?.id, first?.role, first?.sampleId, first?.concentration, first?.dilution, selectedWells.length]);

  if (selectedWells.length === 0) {
    return (
      <div className="inspector">
        <div className="inspector-actions" style={{ borderTop: "none", paddingTop: 0 }}>
          <span style={{ color: "var(--ink-muted)", fontSize: "12px" }}>
            Select any well or drag a rectangle on the plate to inspect, label, or exclude outliers.
          </span>
          {excludedCount > 0 && (
            <button type="button" className="btn btn-sm" onClick={onResetExclusions}>
              Restore {excludedCount} excluded
            </button>
          )}
        </div>
      </div>
    );
  }

  const ids = selectedWells.map((w) => w.id);
  const allExcluded = selectedWells.every((w) => w.excluded);
  const label =
    ids.length === 1
      ? `${ids[0]} (raw ${first.signal !== null ? first.signal : "empty"})`
      : `${ids.length} wells (${ids[0]}..${ids[ids.length - 1]})`;

  const applyPatch = () => {
    const patch: Partial<WellData> = {
      role,
      sampleId: sampleId.trim(),
    };
    if (role === "standard" || role === "qc") {
      const n = Number(concText);
      patch.concentration = concText.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : null;
    } else if (role === "blank") {
      patch.concentration = 0;
      if (!patch.sampleId) patch.sampleId = "Blank";
    } else {
      patch.concentration = null;
    }
    const d = Number(dilText);
    if (Number.isFinite(d) && d > 0) patch.dilution = d;
    onUpdateWells(ids, patch);
  };

  return (
    <div className="inspector">
      <div className="inspector-row">
        <div className="field" style={{ minWidth: 112 }}>
          <label>Selection</label>
          <div className="mono" style={{ fontSize: 12, fontWeight: 600, padding: "5px 0" }}>
            {label}
          </div>
        </div>

        <div className="field">
          <label htmlFor="well-role">Role</label>
          <select id="well-role" value={role} onChange={(e) => setRole(e.target.value as WellRole)}>
            <option value="standard">Standard</option>
            <option value="blank">Blank</option>
            <option value="qc">QC Control</option>
            <option value="unknown">Unknown</option>
            <option value="empty">Empty</option>
          </select>
        </div>

        <div className="field" style={{ flex: "1 1 110px" }}>
          <label htmlFor="well-sample">Sample / Group ID</label>
          <input
            id="well-sample"
            type="text"
            value={sampleId}
            placeholder="e.g. STD-4 or Serum-01"
            onChange={(e) => setSampleId(e.target.value)}
          />
        </div>

        {(role === "standard" || role === "qc") && (
          <div className="field" style={{ width: 96 }}>
            <label htmlFor="well-conc">Conc ({concUnit})</label>
            <input
              id="well-conc"
              className="mono"
              type="number"
              step="any"
              value={concText}
              onChange={(e) => setConcText(e.target.value)}
            />
          </div>
        )}

        {role === "unknown" && (
          <div className="field" style={{ width: 78 }}>
            <label htmlFor="well-dil">Dilution</label>
            <input
              id="well-dil"
              className="mono"
              type="number"
              min="0.1"
              step="any"
              value={dilText}
              onChange={(e) => setDilText(e.target.value)}
            />
          </div>
        )}

        <button type="button" className="btn btn-primary" onClick={applyPatch}>
          Apply
        </button>
      </div>

      <div className="inspector-actions">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className={`btn btn-sm ${allExcluded ? "" : "btn-danger"}`}
            onClick={() => onUpdateWells(ids, { excluded: !allExcluded })}
          >
            {allExcluded ? "Include in fit" : "Exclude outlier from fit"}
          </button>
          {ids.length > 1 && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                onUpdateWells(ids, {
                  role: "unknown",
                  sampleId: sampleId.trim() || `Grp-${ids[0]}`,
                })
              }
            >
              Group as replicates
            </button>
          )}
        </div>
        {excludedCount > 0 && (
          <button type="button" className="btn btn-sm" onClick={onResetExclusions}>
            Restore all ({excludedCount})
          </button>
        )}
      </div>
    </div>
  );
};
