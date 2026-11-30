import { useMemo, useRef, useState } from "react";
import { PlateGrid } from "./components/PlateGrid";
import { ProModal } from "./components/ProModal";
import { ResultsTable } from "./components/ResultsTable";
import { fmtNum, StandardCurveChart } from "./components/StandardCurveChart";
import { WellInspector } from "./components/WellInspector";
import { analyzePlate } from "./lib/analysis";
import type { ColormapId } from "./lib/colormaps";
import {
  buildRawPlateCsv,
  buildResultsCsv,
  downloadBlob,
  downloadCurveSvg,
  downloadLabQcPdf,
} from "./lib/exporters";
import { parsePlateFile, sha256Hex } from "./lib/parser";
import { cloneDataset, SAMPLE_PLATES } from "./lib/samplePlates";
import type {
  AnalysisSettings,
  CurveModel,
  PlateDataset,
  PlateViewMode,
  SampleResultRow,
  WeightingMode,
  WellData,
} from "./lib/types";

export default function App() {
  const [dataset, setDataset] = useState<PlateDataset>(() => cloneDataset(SAMPLE_PLATES[0]));
  const [viewMode, setViewMode] = useState<PlateViewMode>("heatmap");
  const [colormap, setColormap] = useState<ColormapId>("blue");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(["D1"]));
  const [hoveredWellIds, setHoveredWellIds] = useState<Set<string>>(() => new Set());
  const [hoveredSample, setHoveredSample] = useState<SampleResultRow | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [importNotice, setImportNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [proOpen, setProOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const analysis = useMemo(
    () => analyzePlate(dataset.wells, dataset.settings),
    [dataset.wells, dataset.settings],
  );

  const selectedWells = useMemo(
    () => dataset.wells.filter((w) => selectedIds.has(w.id)),
    [dataset.wells, selectedIds],
  );

  const updateSettings = (patch: Partial<AnalysisSettings>) => {
    setDataset((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const updateWells = (ids: string[], patch: Partial<WellData>) => {
    const idSet = new Set(ids);
    setDataset((prev) => ({
      ...prev,
      wells: prev.wells.map((w) => (idSet.has(w.id) ? { ...w, ...patch } : w)),
    }));
  };

  const resetExclusions = () => {
    setDataset((prev) => ({
      ...prev,
      wells: prev.wells.map((w) => (w.excluded ? { ...w, excluded: false } : w)),
    }));
  };

  const handleLoadSample = (id: string) => {
    const found = SAMPLE_PLATES.find((p) => p.id === id);
    if (!found) return;
    setDataset(cloneDataset(found));
    setSelectedIds(new Set(id === "il6-elisa-4pl" ? ["D1"] : []));
    setImportNotice(null);
  };

  const handleFile = async (file: File) => {
    try {
      const [parsed, hash] = await Promise.all([
        parsePlateFile(file),
        file.arrayBuffer().then(sha256Hex),
      ]);
      setDataset((prev) => ({
        id: `upload-${Date.now()}`,
        name: file.name.replace(/\.[^.]+$/, ""),
        description: `${parsed.formatDetected} (${parsed.populatedCount} populated wells)`,
        sourceLabel: file.name,
        sourceHash: hash.slice(0, 12),
        loadedAt: new Date().toLocaleTimeString(),
        settings: { ...prev.settings },
        wells: parsed.wells,
      }));
      setSelectedIds(new Set());
      setImportNotice({
        kind: "ok",
        text: `Loaded ${file.name} locally (${parsed.formatDetected}, ${parsed.populatedCount} wells, SHA-256 ${hash.slice(0, 12)}).${parsed.warnings.length > 0 ? " " + parsed.warnings.join(" ") : ""}`,
      });
    } catch (err) {
      setImportNotice({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to parse plate file.",
      });
    }
  };

  const handleHoverWell = (well: WellData | null) => {
    if (!well) {
      setHoveredWellIds(new Set());
      setHoveredSample(null);
      return;
    }
    if (well.sampleId) {
      const siblingIds = dataset.wells
        .filter((w) => w.role === well.role && w.sampleId === well.sampleId)
        .map((w) => w.id);
      setHoveredWellIds(new Set(siblingIds));
      const matchedSample = analysis.samples.find(
        (s) => s.role === well.role && s.sampleId === well.sampleId,
      );
      setHoveredSample(matchedSample ?? null);
    } else {
      setHoveredWellIds(new Set([well.id]));
      setHoveredSample(null);
    }
  };

  const flaggedTotal = analysis.summary.samplesWarn + analysis.summary.samplesFail;

  return (
    <div>
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
            </span>
            <span>WellBench</span>
          </div>
          <span className="privacy-pill" title="All parsing, regression, and exports execute in browser memory with zero outbound uploads">
            <span className="privacy-dot" />
            LOCAL-ONLY | 0 BYTES UPLOADED
          </span>
        </div>

        <div className="topbar-controls">
          <select
            aria-label="Load sample assay plate"
            className="topbar-select"
            value={SAMPLE_PLATES.some((s) => s.id === dataset.id) ? dataset.id : ""}
            onChange={(e) => handleLoadSample(e.target.value)}
          >
            {!SAMPLE_PLATES.some((s) => s.id === dataset.id) && (
              <option value="">Imported: {dataset.name}</option>
            )}
            {SAMPLE_PLATES.map((p) => (
              <option key={p.id} value={p.id}>
                Sample: {p.name}
              </option>
            ))}
          </select>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.txt,.xlsx"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = "";
            }}
          />
          <button type="button" className="btn btn-dark" onClick={() => fileInputRef.current?.click()}>
            Import CSV / XLSX
          </button>

          <button
            type="button"
            className="btn btn-dark"
            onClick={() => {
              const slug = dataset.name.replace(/[^a-z0-9_-]+/gi, "_").toLowerCase();
              downloadBlob(`${slug}_results.csv`, buildResultsCsv(dataset, analysis), "text/csv;charset=utf-8");
            }}
          >
            Export CSV
          </button>

          <button
            type="button"
            className="btn btn-dark"
            onClick={() => {
              const ok = downloadCurveSvg(svgRef.current, dataset.name);
              if (!ok) {
                setImportNotice({
                  kind: "error",
                  text: "Switch chart tab to Dose-Response Curve to export vector SVG.",
                });
              }
            }}
          >
            Export SVG
          </button>

          <button
            type="button"
            className="btn btn-primary"
            disabled={exportingPdf}
            onClick={async () => {
              setExportingPdf(true);
              try {
                await downloadLabQcPdf(dataset, analysis);
              } finally {
                setExportingPdf(false);
              }
            }}
          >
            {exportingPdf ? "Building PDF..." : "Export PDF Report"}
          </button>

          <button type="button" className="btn btn-pro" onClick={() => setProOpen(true)}>
            Pro Batch Mode
          </button>
        </div>
      </header>

      <main
        className="workspace"
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void handleFile(f);
        }}
      >
        <section className={`assay-strip${dragOver ? " drag-over" : ""}`}>
          <div className="assay-meta">
            <h1>{dataset.name}</h1>
            <div className="assay-meta-sub">
              <span>{dataset.sourceLabel}</span>
              <span className="mono">SHA-256: {dataset.sourceHash}</span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const slug = dataset.name.replace(/[^a-z0-9_-]+/gi, "_").toLowerCase();
                  downloadBlob(`${slug}_raw_reader.csv`, buildRawPlateCsv(dataset), "text/csv;charset=utf-8");
                }}
              >
                Sample Reader CSV
              </button>
            </div>
          </div>

          <div className="kpi-bar" aria-label="Plate quality summary">
            <div className="kpi-cell">
              <div className="kpi-label">Standards</div>
              <div
                className={`kpi-val ${
                  analysis.summary.standardsPassed === analysis.summary.standardsTotal ? "pass" : "warn"
                }`}
              >
                {analysis.summary.standardsPassed}/{analysis.summary.standardsTotal} OK
              </div>
            </div>
            <div className="kpi-cell">
              <div className="kpi-label">R^2 ({analysis.fit.fittedModel.toUpperCase()})</div>
              <div className={`kpi-val ${analysis.fit.rSquared >= 0.99 ? "pass" : "warn"}`}>
                {analysis.fit.rSquared.toFixed(4)}
              </div>
            </div>
            <div className="kpi-cell">
              <div className="kpi-label">LOD (3.3 SD)</div>
              <div className="kpi-val">
                {analysis.limits.lodConc !== null
                  ? `${fmtNum(analysis.limits.lodConc, 2)} ${dataset.settings.concUnit}`
                  : "-"}
              </div>
            </div>
            <div className="kpi-cell">
              <div className="kpi-label">Flagged</div>
              <div className={`kpi-val ${flaggedTotal === 0 ? "pass" : analysis.summary.samplesFail > 0 ? "fail" : "warn"}`}>
                {flaggedTotal} / {analysis.samples.length}
              </div>
            </div>
            <div className="kpi-cell">
              <div className="kpi-label">Edge Drift</div>
              <div
                className={`kpi-val ${
                  analysis.summary.edgeDriftPct !== null && Math.abs(analysis.summary.edgeDriftPct) > 15
                    ? "warn"
                    : ""
                }`}
              >
                {analysis.summary.edgeDriftPct !== null
                  ? `${analysis.summary.edgeDriftPct >= 0 ? "+" : ""}${analysis.summary.edgeDriftPct.toFixed(1)}%`
                  : "-"}
              </div>
            </div>
          </div>
        </section>

        {importNotice && (
          <div className={`notice-bar ${importNotice.kind === "error" ? "error" : "ok"}`}>
            {importNotice.text}
          </div>
        )}

        <div className="workbench-grid">
          {/* Left: 96-Well Plate + Inspector */}
          <section className="panel">
            <div className="panel-header">
              <span className="panel-title">96-Well Plate Map</span>
              <div className="segmented" role="tablist" aria-label="Plate color overlay">
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "heatmap"}
                  className={viewMode === "heatmap" ? "active" : ""}
                  onClick={() => setViewMode("heatmap")}
                >
                  Heatmap
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "roles"}
                  className={viewMode === "roles" ? "active" : ""}
                  onClick={() => setViewMode("roles")}
                >
                  Roles
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "qc"}
                  className={viewMode === "qc" ? "active" : ""}
                  onClick={() => setViewMode("qc")}
                >
                  QC Flags
                </button>
              </div>
            </div>

            <div className="panel-body">
              <PlateGrid
                wells={dataset.wells}
                viewMode={viewMode}
                colormap={colormap}
                onColormapChange={setColormap}
                selectedIds={selectedIds}
                hoveredWellIds={hoveredWellIds}
                wellFlags={analysis.wellFlags}
                onSelectChange={setSelectedIds}
                onHoverWell={handleHoverWell}
              />
            </div>

            <WellInspector
              selectedWells={selectedWells}
              concUnit={dataset.settings.concUnit}
              onUpdateWells={updateWells}
              onResetExclusions={resetExclusions}
              excludedCount={analysis.summary.excludedWells}
            />
          </section>

          {/* Right: Curve Fit + Diagnostics */}
          <section className="panel">
            <div className="panel-header">
              <span className="panel-title">Regression &amp; Bioanalytical Fit</span>
              <span className="mono" style={{ fontSize: 11, color: "var(--ink-subtle)" }}>
                {analysis.fit.direction} | {analysis.fit.iterations} iter
              </span>
            </div>

            <div className="controls-strip">
              <label>
                Model
                <select
                  value={dataset.settings.model}
                  onChange={(e) => updateSettings({ model: e.target.value as CurveModel })}
                >
                  <option value="4pl">4PL Logistic</option>
                  <option value="5pl">5PL Asymmetric</option>
                  <option value="linear">Linear</option>
                </select>
              </label>

              <label>
                Weight
                <select
                  value={dataset.settings.weighting}
                  onChange={(e) => updateSettings({ weighting: e.target.value as WeightingMode })}
                >
                  <option value="1/y2">1/Y^2 (ELISA std)</option>
                  <option value="1/y">1/Y</option>
                  <option value="none">Unweighted</option>
                </select>
              </label>

              <label>
                Max %CV
                <input
                  type="number"
                  min={1}
                  max={50}
                  style={{ width: 54 }}
                  value={dataset.settings.cvThresholdPct}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v > 0) updateSettings({ cvThresholdPct: v });
                  }}
                />
              </label>

              <label style={{ cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={dataset.settings.subtractBlank}
                  onChange={(e) => updateSettings({ subtractBlank: e.target.checked })}
                />
                Blank-subtract
              </label>
            </div>

            <div className="panel-body">
              <StandardCurveChart
                wells={dataset.wells}
                analysis={analysis}
                settings={dataset.settings}
                hoveredSample={hoveredSample}
                hoveredWellIds={hoveredWellIds}
                onSelectModel={(m) => updateSettings({ model: m })}
                onHoverWellIds={(ids) => setHoveredWellIds(new Set(ids))}
                svgRef={svgRef}
              />
            </div>
          </section>
        </div>

        <ResultsTable
          analysis={analysis}
          settings={dataset.settings}
          hoveredWellIds={hoveredWellIds}
          onHoverSample={setHoveredSample}
          onHoverWellIds={(ids) => setHoveredWellIds(new Set(ids))}
          onSelectWells={setSelectedIds}
        />

        <footer className="footer-bar">
          <span>WellBench runs 100% in browser memory. Works offline with zero server storage of assay files.</span>
          <span className="mono">4PL/5PL Levenberg-Marquardt | ICH Q2(R1) LOB/LOD/LOQ | MIT</span>
        </footer>
      </main>

      <ProModal open={proOpen} onClose={() => setProOpen(false)} />
    </div>
  );
}
