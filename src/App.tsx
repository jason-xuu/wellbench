import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PlateGrid } from "./components/PlateGrid";
import { ProModal } from "./components/ProModal";
import { ResultsTable } from "./components/ResultsTable";
import { ReviewQueue } from "./components/ReviewQueue";
import { fmtNum, StandardCurveChart } from "./components/StandardCurveChart";
import { WellInspector } from "./components/WellInspector";
import { buildReviewQueue } from "./lib/advisor";
import { analyzePlate } from "./lib/analysis";
import type { ColormapId } from "./lib/colormaps";
import {
  buildRawPlateCsv,
  buildResultsCsv,
  buildResultsTsv,
  downloadBlob,
  downloadCurveSvg,
  downloadLabQcPdf,
} from "./lib/exporters";
import { parsePlateFile, parsePlateText, sha256Hex } from "./lib/parser";
import { cloneDataset, SAMPLE_PLATES } from "./lib/samplePlates";
import {
  applyLayoutTemplate,
  loadLayoutTemplate,
  loadSavedColormap,
  loadSavedSession,
  saveColormap,
  saveLayoutTemplate,
  saveSession,
  type SavedPlateTemplate,
} from "./lib/storage";
import type {
  AnalysisSettings,
  CurveModel,
  PlateDataset,
  PlateViewMode,
  SampleResultRow,
  WeightingMode,
  WellData,
} from "./lib/types";

const MAX_HISTORY = 30;

export default function App() {
  const [dataset, setDataset] = useState<PlateDataset>(
    () => loadSavedSession() ?? cloneDataset(SAMPLE_PLATES[0]),
  );
  const [past, setPast] = useState<PlateDataset[]>([]);
  const [future, setFuture] = useState<PlateDataset[]>([]);

  const [viewMode, setViewMode] = useState<PlateViewMode>("heatmap");
  const [colormap, setColormap] = useState<ColormapId>(() => loadSavedColormap());
  const [savedTemplate, setSavedTemplate] = useState<SavedPlateTemplate | null>(() => loadLayoutTemplate());

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(["D1"]));
  const [hoveredWellIds, setHoveredWellIds] = useState<Set<string>>(() => new Set());
  const [hoveredSample, setHoveredSample] = useState<SampleResultRow | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [importNotice, setImportNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [toast, setToast] = useState<{ text: string; canUndo?: boolean } | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [proOpen, setProOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, canUndo = false) => {
    setToast({ text, canUndo });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  // Auto-persist workspace locally so refresh never wipes edits
  useEffect(() => {
    saveSession(dataset);
  }, [dataset]);

  useEffect(() => {
    saveColormap(colormap);
  }, [colormap]);

  // Close Export dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const commitChange = useCallback(
    (updater: (prev: PlateDataset) => PlateDataset) => {
      setDataset((prev) => {
        const next = updater(prev);
        setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), cloneDataset(prev)]);
        setFuture([]);
        return next;
      });
    },
    [],
  );

  const handleUndo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1];
      setDataset((cur) => {
        setFuture((f) => [cloneDataset(cur), ...f.slice(0, MAX_HISTORY - 1)]);
        return previous;
      });
      showToast("Undid last edit");
      return p.slice(0, -1);
    });
  }, [showToast]);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setDataset((cur) => {
        setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), cloneDataset(cur)]);
        return next;
      });
      showToast("Redid edit");
      return f.slice(1);
    });
  }, [showToast]);

  const analysis = useMemo(
    () => analyzePlate(dataset.wells, dataset.settings),
    [dataset.wells, dataset.settings],
  );

  const reviewQueue = useMemo(
    () => buildReviewQueue(dataset.wells, dataset.settings, analysis),
    [dataset.wells, dataset.settings, analysis],
  );

  const selectedWells = useMemo(
    () => dataset.wells.filter((w) => selectedIds.has(w.id)),
    [dataset.wells, selectedIds],
  );

  const updateSettings = useCallback(
    (patch: Partial<AnalysisSettings>) => {
      commitChange((prev) => ({
        ...prev,
        settings: { ...prev.settings, ...patch },
      }));
    },
    [commitChange],
  );

  const updateWells = useCallback(
    (ids: string[], patch: Partial<WellData>, toastMsg?: string) => {
      const idSet = new Set(ids);
      commitChange((prev) => ({
        ...prev,
        wells: prev.wells.map((w) => (idSet.has(w.id) ? { ...w, ...patch } : w)),
      }));
      if (toastMsg) showToast(toastMsg, true);
    },
    [commitChange, showToast],
  );

  const applyWellPatches = useCallback(
    (patches: Record<string, Partial<WellData>>, toastMsg?: string) => {
      commitChange((prev) => ({
        ...prev,
        wells: prev.wells.map((w) => (patches[w.id] ? { ...w, ...patches[w.id] } : w)),
      }));
      if (toastMsg) showToast(toastMsg, true);
    },
    [commitChange, showToast],
  );

  const resetExclusions = useCallback(() => {
    commitChange((prev) => ({
      ...prev,
      wells: prev.wells.map((w) => (w.excluded ? { ...w, excluded: false } : w)),
    }));
    showToast("Restored all excluded wells", true);
  }, [commitChange, showToast]);

  const handleLoadSample = (id: string) => {
    const found = SAMPLE_PLATES.find((p) => p.id === id);
    if (!found) return;
    commitChange(() => cloneDataset(found));
    setSelectedIds(new Set(id === "il6-elisa-4pl" ? ["D1"] : []));
    setImportNotice(null);
    showToast(`Loaded ${found.name}`);
  };

  const ingestPastedText = useCallback(
    async (text: string) => {
      const parsed = parsePlateText(text);
      const buf = new TextEncoder().encode(text).buffer;
      const hash = await sha256Hex(buf);
      commitChange((prev) => ({
        id: `paste-${Date.now()}`,
        name: `Pasted Plate (${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`,
        description: `${parsed.formatDetected} (${parsed.populatedCount} populated wells)`,
        sourceLabel: "Clipboard paste (Excel / Sheets)",
        sourceHash: hash.slice(0, 12),
        loadedAt: new Date().toLocaleTimeString(),
        settings: { ...prev.settings },
        wells: parsed.wells,
      }));
      setSelectedIds(new Set());
      setImportNotice({
        kind: "ok",
        text: `Pasted ${parsed.populatedCount} wells locally (${parsed.formatDetected}, SHA-256 ${hash.slice(0, 12)}).${parsed.warnings.length > 0 ? " " + parsed.warnings.join(" ") : ""}`,
      });
      showToast(`Pasted ${parsed.populatedCount} wells from clipboard`, true);
    },
    [commitChange, showToast],
  );

  const handleFile = async (file: File) => {
    try {
      const [parsed, hash] = await Promise.all([
        parsePlateFile(file),
        file.arrayBuffer().then(sha256Hex),
      ]);
      commitChange((prev) => ({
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
      showToast(`Loaded ${file.name} (${parsed.populatedCount} wells)`, true);
    } catch (err) {
      setImportNotice({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to parse plate file.",
      });
    }
  };

  const handlePasteButton = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setImportNotice({ kind: "error", text: "Clipboard is empty. Copy an 8x12 block from Excel first." });
        return;
      }
      await ingestPastedText(text);
    } catch {
      setImportNotice({
        kind: "error",
        text: "Browser blocked clipboard button read. Press Cmd+V (or Ctrl+V) anywhere on the page to paste directly.",
      });
    }
  };

  const handleCopyForExcel = useCallback(async () => {
    const tsv = buildResultsTsv(dataset, analysis);
    try {
      await navigator.clipboard.writeText(tsv);
      showToast(`Copied ${analysis.samples.length} sample rows (paste straight into Excel or Benchling)`);
    } catch {
      const slug = dataset.name.replace(/[^a-z0-9_-]+/gi, "_").toLowerCase();
      downloadBlob(`${slug}_results.tsv`, tsv, "text/tab-separated-values;charset=utf-8");
      showToast("Downloaded TSV (clipboard unavailable)");
    }
  }, [dataset, analysis, showToast]);

  // Global keyboard shortcuts + zero-friction Excel Cmd+V paste
  useEffect(() => {
    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !isTypingTarget(e.target)) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (e.key === "Escape") {
        setExportMenuOpen(false);
        setProOpen(false);
        if (!isTypingTarget(e.target)) setSelectedIds(new Set());
        return;
      }
      if (e.key.toLowerCase() === "e" && !e.metaKey && !e.ctrlKey && !isTypingTarget(e.target)) {
        if (selectedWells.length > 0) {
          const allExcl = selectedWells.every((w) => w.excluded);
          updateWells(
            selectedWells.map((w) => w.id),
            { excluded: !allExcl },
            allExcl ? `Included ${selectedWells.length} well(s)` : `Excluded ${selectedWells.length} well(s)`,
          );
        }
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (!text.trim() || !text.includes("\n")) return;
      e.preventDefault();
      ingestPastedText(text).catch((err) => {
        setImportNotice({
          kind: "error",
          text: err instanceof Error ? err.message : "Could not parse pasted table as a 96-well plate.",
        });
      });
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
    };
  }, [handleUndo, handleRedo, ingestPastedText, selectedWells, updateWells]);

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
          <span
            className="privacy-pill"
            title="All parsing, regression, and exports execute in browser memory with zero outbound uploads"
          >
            <span className="privacy-dot" />
            LOCAL-ONLY | 0 BYTES UPLOADED
          </span>
        </div>

        {/* Hick-Hyman streamlined chrome: Data Source, Undo/Redo, Unified Export, Pro */}
        <div className="topbar-controls">
          <select
            aria-label="Load sample assay plate"
            className="topbar-select"
            value={SAMPLE_PLATES.some((s) => s.id === dataset.id) ? dataset.id : ""}
            onChange={(e) => handleLoadSample(e.target.value)}
          >
            {!SAMPLE_PLATES.some((s) => s.id === dataset.id) && (
              <option value="">Active: {dataset.name}</option>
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

          <button
            type="button"
            className="btn btn-dark"
            title="Paste an 8x12 block directly from Excel or Google Sheets (or press Cmd+V anywhere)"
            onClick={() => void handlePasteButton()}
          >
            Paste Excel
          </button>

          <button type="button" className="btn btn-dark" onClick={() => fileInputRef.current?.click()}>
            Import File
          </button>

          <button
            type="button"
            className="btn btn-dark"
            disabled={past.length === 0}
            title="Undo (Cmd+Z)"
            onClick={handleUndo}
          >
            Undo
          </button>

          <button
            type="button"
            className="btn btn-dark"
            disabled={future.length === 0}
            title="Redo (Cmd+Shift+Z)"
            onClick={handleRedo}
          >
            Redo
          </button>

          <div className="dropdown" ref={exportMenuRef}>
            <button
              type="button"
              className="btn btn-primary"
              aria-expanded={exportMenuOpen}
              onClick={() => setExportMenuOpen((o) => !o)}
            >
              {exportingPdf ? "Building PDF..." : "Export / Copy ▾"}
            </button>
            {exportMenuOpen && (
              <div className="dropdown-menu" role="menu">
                <button
                  type="button"
                  className="dropdown-item"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    void handleCopyForExcel();
                  }}
                >
                  <strong>Copy for Excel / Benchling</strong>
                  <small>Tab-separated table straight to clipboard</small>
                </button>
                <button
                  type="button"
                  className="dropdown-item"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    const slug = dataset.name.replace(/[^a-z0-9_-]+/gi, "_").toLowerCase();
                    downloadBlob(
                      `${slug}_results.csv`,
                      buildResultsCsv(dataset, analysis),
                      "text/csv;charset=utf-8",
                    );
                    showToast("Downloaded full QC results CSV");
                  }}
                >
                  <strong>Download Results CSV</strong>
                  <small>Unknowns, QC controls, standards &amp; fit params</small>
                </button>
                <button
                  type="button"
                  className="dropdown-item"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    const ok = downloadCurveSvg(svgRef.current, dataset.name);
                    if (ok) {
                      showToast("Downloaded vector SVG curve");
                    } else {
                      setImportNotice({
                        kind: "error",
                        text: "Switch chart tab to Dose-Response Curve to export vector SVG.",
                      });
                    }
                  }}
                >
                  <strong>Download Publication SVG</strong>
                  <small>Editable vector figure for Illustrator / Prism</small>
                </button>
                <button
                  type="button"
                  className="dropdown-item"
                  role="menuitem"
                  disabled={exportingPdf}
                  onClick={async () => {
                    setExportMenuOpen(false);
                    setExportingPdf(true);
                    try {
                      await downloadLabQcPdf(dataset, analysis);
                      showToast("Downloaded vector PDF Lab QC Report");
                    } finally {
                      setExportingPdf(false);
                    }
                  }}
                >
                  <strong>Download Lab QC PDF Report</strong>
                  <small>Heatmap, curve, recovery table, SHA-256 hash</small>
                </button>
                <div className="dropdown-divider" />
                <button
                  type="button"
                  className="dropdown-item"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    const tpl = saveLayoutTemplate(dataset);
                    setSavedTemplate(tpl);
                    showToast("Saved 96-well layout template locally");
                  }}
                >
                  <strong>Save Plate Layout as Template</strong>
                  <small>Reuse roles, standards &amp; dilutions on future runs</small>
                </button>
                {savedTemplate && (
                  <button
                    type="button"
                    className="dropdown-item"
                    role="menuitem"
                    onClick={() => {
                      setExportMenuOpen(false);
                      commitChange((prev) => ({
                        ...prev,
                        wells: applyLayoutTemplate(prev.wells, savedTemplate),
                      }));
                      showToast(`Applied saved layout from ${savedTemplate.name}`, true);
                    }}
                  >
                    <strong>Apply Saved Layout ({savedTemplate.name.slice(0, 18)})</strong>
                    <small>Saved locally at {savedTemplate.savedAt}</small>
                  </button>
                )}
                <button
                  type="button"
                  className="dropdown-item"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    const slug = dataset.name.replace(/[^a-z0-9_-]+/gi, "_").toLowerCase();
                    downloadBlob(`${slug}_raw_reader.csv`, buildRawPlateCsv(dataset), "text/csv;charset=utf-8");
                    showToast("Downloaded raw reader CSV sample");
                  }}
                >
                  <strong>Download Sample Reader CSV</strong>
                  <small>Test drag-and-drop import with this plate</small>
                </button>
              </div>
            )}
          </div>

          <button type="button" className="btn btn-pro" onClick={() => setProOpen(true)}>
            Pro Batch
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
              <span style={{ color: "var(--ink-subtle)" }}>
                Tip: press Cmd+V to paste directly from Excel, E to exclude selected well
              </span>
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
              <div
                className={`kpi-val ${
                  flaggedTotal === 0 ? "pass" : analysis.summary.samplesFail > 0 ? "fail" : "warn"
                }`}
              >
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

        <ReviewQueue
          queue={reviewQueue}
          onExcludeWell={(wellId) => {
            updateWells([wellId], { excluded: true }, `Excluded outlier well ${wellId} from curve fit`);
            setSelectedIds(new Set([wellId]));
          }}
          onSwitchModel={(model) => {
            updateSettings({ model });
            showToast(`Switched curve model to ${model.toUpperCase()}`, true);
          }}
          onHoverWells={(ids) => setHoveredWellIds(new Set(ids))}
          onSelectWells={(ids) => setSelectedIds(new Set(ids))}
          onQuickCopyExcel={() => void handleCopyForExcel()}
        />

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
              onUpdateWells={(ids, patch) =>
                updateWells(ids, patch, patch.excluded !== undefined ? (patch.excluded ? `Excluded ${ids.join(",")}` : `Included ${ids.join(",")}`) : `Updated ${ids.length} well(s)`)
              }
              onApplyWellPatches={applyWellPatches}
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
                  style={{ width: 50 }}
                  value={dataset.settings.cvThresholdPct}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v > 0) updateSettings({ cvThresholdPct: v });
                  }}
                />
              </label>

              <label>
                Conc
                <input
                  type="text"
                  list="conc-unit-presets"
                  aria-label="Concentration unit"
                  style={{ width: 66 }}
                  value={dataset.settings.concUnit}
                  onChange={(e) => updateSettings({ concUnit: e.target.value || "conc" })}
                />
                <datalist id="conc-unit-presets">
                  <option value="pg/mL" />
                  <option value="ng/mL" />
                  <option value="ug/mL" />
                  <option value="ng/L" />
                  <option value="nM" />
                  <option value="uM" />
                  <option value="IU/mL" />
                </datalist>
              </label>

              <label>
                Signal
                <input
                  type="text"
                  list="signal-unit-presets"
                  aria-label="Signal unit"
                  style={{ width: 64 }}
                  value={dataset.settings.signalUnit}
                  onChange={(e) => updateSettings({ signalUnit: e.target.value || "Signal" })}
                />
                <datalist id="signal-unit-presets">
                  <option value="OD450" />
                  <option value="OD405" />
                  <option value="RFU" />
                  <option value="RLU" />
                  <option value="MFI" />
                  <option value="Abs" />
                </datalist>
              </label>

              <label style={{ cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={dataset.settings.subtractBlank}
                  onChange={(e) => updateSettings({ subtractBlank: e.target.checked })}
                />
                Blank-sub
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
          <span>
            WellBench executes 100% locally in browser memory. Okabe-Ito CVD-safe semantics + Cividis/Batlow
            perceptual scales.
          </span>
          <span className="mono">4PL/5PL Levenberg-Marquardt | ICH Q2(R1) LOB/LOD/LOQ | MIT</span>
        </footer>
      </main>

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <span>{toast.text}</span>
          {toast.canUndo && past.length > 0 && (
            <button type="button" className="btn btn-dark btn-sm" onClick={handleUndo}>
              Undo
            </button>
          )}
        </div>
      )}

      <ProModal open={proOpen} onClose={() => setProOpen(false)} />
    </div>
  );
}
