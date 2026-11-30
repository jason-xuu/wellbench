import React, { useMemo, useState } from "react";
import { evalCurve } from "../lib/curveFit";
import type {
  AnalysisSettings,
  CurveModel,
  PlateAnalysis,
  SampleResultRow,
  WellData,
} from "../lib/types";

interface StandardCurveChartProps {
  wells: WellData[];
  analysis: PlateAnalysis;
  settings: AnalysisSettings;
  hoveredSample: SampleResultRow | null;
  hoveredWellIds: Set<string>;
  onSelectModel: (m: CurveModel) => void;
  onHoverWellIds: (ids: string[]) => void;
  svgRef?: React.RefObject<SVGSVGElement | null>;
}

export function fmtNum(v: number | null, sig = 3): string {
  if (v === null || !Number.isFinite(v)) return "-";
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a >= 10000 || a < 0.001) return v.toExponential(2);
  if (a >= 100) return v.toFixed(1);
  if (a >= 10) return v.toFixed(2);
  return v.toPrecision(sig);
}

export const StandardCurveChart: React.FC<StandardCurveChartProps> = ({
  wells,
  analysis,
  settings,
  hoveredSample,
  hoveredWellIds,
  onSelectModel,
  onHoverWellIds,
  svgRef,
}) => {
  const [plotTab, setPlotTab] = useState<"curve" | "recovery">("curve");
  const { fit, limits, standards, comparisons } = analysis;

  const blankOffset = settings.subtractBlank && limits.blankMean !== null ? 0 : 0;
  // Note: standards[].meanSignal already reflects settings.subtractBlank;
  // for individual well dots we compute raw offset from blank wells
  const rawBlankMean = useMemo(() => {
    const b = wells
      .filter((w) => w.role === "blank" && !w.excluded && w.signal !== null)
      .map((w) => w.signal as number);
    return b.length > 0 ? b.reduce((a, c) => a + c, 0) / b.length : 0;
  }, [wells]);

  const effectiveBlankSub = settings.subtractBlank ? rawBlankMean : blankOffset;

  const W = 620;
  const H = 310;
  const pad = { top: 20, right: 24, bottom: 44, left: 72 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const stdPoints = useMemo(() => {
    return wells
      .filter((w) => w.role === "standard" && w.concentration !== null && w.concentration > 0 && w.signal !== null)
      .map((w) => ({
        wellId: w.id,
        x: w.concentration as number,
        y: (w.signal as number) - effectiveBlankSub,
        excluded: w.excluded,
        levelId: w.sampleId || `STD-${w.concentration}`,
      }));
  }, [wells, effectiveBlankSub]);

  const { logMin, logMax, yMin, yMax } = useMemo(() => {
    const xs = stdPoints.map((p) => p.x);
    if (limits.lodConc && limits.lodConc > 0) xs.push(limits.lodConc);
    if (hoveredSample?.interpolatedConc && hoveredSample.interpolatedConc > 0) {
      xs.push(hoveredSample.interpolatedConc);
    }
    const minX = xs.length > 0 ? Math.min(...xs) : 1;
    const maxX = xs.length > 0 ? Math.max(...xs) : 1000;
    const lMin = Math.log10(minX) - 0.25;
    const lMax = Math.log10(maxX) + 0.25;

    const ys = stdPoints.map((p) => p.y);
    if (limits.blankMean !== null) ys.push(limits.blankMean);
    if (hoveredSample) ys.push(hoveredSample.meanSignal);
    const minYVal = ys.length > 0 ? Math.min(...ys) : 0;
    const maxYVal = ys.length > 0 ? Math.max(...ys) : 1;
    const ySpan = Math.max(maxYVal - minYVal, 1e-6);
    return {
      logMin: lMin,
      logMax: lMax,
      yMin: minYVal - 0.08 * ySpan,
      yMax: maxYVal + 0.1 * ySpan,
    };
  }, [stdPoints, limits.lodConc, limits.blankMean, hoveredSample]);

  const xScale = (conc: number) => {
    const lx = Math.log10(Math.max(conc, 1e-9));
    return pad.left + ((lx - logMin) / Math.max(logMax - logMin, 1e-6)) * plotW;
  };

  const yScale = (val: number) => {
    return pad.top + (1 - (val - yMin) / Math.max(yMax - yMin, 1e-6)) * plotH;
  };

  const curvePath = useMemo(() => {
    const steps = 140;
    const pts: string[] = [];
    for (let i = 0; i <= steps; i++) {
      const lx = logMin + (i / steps) * (logMax - logMin);
      const x = Math.pow(10, lx);
      const y = evalCurve(fit.fittedModel, fit.params, x);
      if (!Number.isFinite(y)) continue;
      const sx = pad.left + (i / steps) * plotW;
      const sy = Math.max(pad.top - 10, Math.min(H - pad.bottom + 10, yScale(y)));
      pts.push(`${pts.length === 0 ? "M" : "L"}${sx.toFixed(1)},${sy.toFixed(1)}`);
    }
    return pts.join(" ");
  }, [fit, logMin, logMax, yMin, yMax]);

  const xTicks = useMemo(() => {
    const startPow = Math.ceil(logMin);
    const endPow = Math.floor(logMax);
    const out: number[] = [];
    for (let p = startPow; p <= endPow; p++) out.push(Math.pow(10, p));
    if (out.length < 3) {
      for (let i = 0; i <= 4; i++) {
        out.push(Math.pow(10, logMin + (i / 4) * (logMax - logMin)));
      }
    }
    return out;
  }, [logMin, logMax]);

  const yTicks = useMemo(() => {
    const out: number[] = [];
    for (let i = 0; i <= 4; i++) {
      out.push(yMin + (i / 4) * (yMax - yMin));
    }
    return out;
  }, [yMin, yMax]);

  // Best AICc badge across the 3 models
  const bestAiccModel = useMemo(() => {
    const list: CurveModel[] = ["4pl", "5pl", "linear"];
    return list.reduce((best, m) => (comparisons[m].aicc < comparisons[best].aicc ? m : best), "4pl" as CurveModel);
  }, [comparisons]);

  // Recovery plot scaling (60% to 140% band)
  const recYMin = 60;
  const recYMax = 140;
  const recScale = (pct: number) =>
    pad.top + (1 - (Math.max(recYMin, Math.min(recYMax, pct)) - recYMin) / (recYMax - recYMin)) * plotH;

  const nonZeroStds = standards.filter((s) => s.nominalConc > 0);

  return (
    <div>
      {fit.usedFallback && fit.fallbackReason && (
        <div className="fallback-banner">{fit.fallbackReason}</div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <div className="segmented" role="tablist" aria-label="Chart view">
          <button
            type="button"
            role="tab"
            aria-selected={plotTab === "curve"}
            className={plotTab === "curve" ? "active" : ""}
            onClick={() => setPlotTab("curve")}
          >
            Dose-Response Curve
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={plotTab === "recovery"}
            className={plotTab === "recovery" ? "active" : ""}
            onClick={() => setPlotTab("recovery")}
          >
            Standard % Recovery
          </button>
        </div>
        <span className="mono" style={{ fontSize: 11, color: "var(--ink-subtle)" }}>
          {fit.fittedModel.toUpperCase()} | weight {fit.weighting} | n={fit.nPoints}
        </span>
      </div>

      <div className="chart-wrap">
        {plotTab === "curve" ? (
          <svg
            ref={svgRef}
            className="chart-svg"
            viewBox={`0 0 ${W} ${H}`}
            xmlns="http://www.w3.org/2000/svg"
            role="img"
            aria-label="Standard curve dose-response plot"
          >
            <rect x={0} y={0} width={W} height={H} fill="#ffffff" />

            {/* Shaded empirical LLOQ-ULOQ dynamic range */}
            {limits.lloq !== null && limits.uloq !== null && limits.lloq < limits.uloq && (
              <rect
                x={Math.max(pad.left, xScale(limits.lloq))}
                y={pad.top}
                width={Math.max(
                  0,
                  Math.min(W - pad.right, xScale(limits.uloq)) - Math.max(pad.left, xScale(limits.lloq)),
                )}
                height={plotH}
                fill="#0b6b6b"
                fillOpacity={0.055}
              />
            )}

            {/* Horizontal grid lines */}
            {yTicks.map((yt, idx) => {
              const py = yScale(yt);
              return (
                <g key={idx}>
                  <line x1={pad.left} x2={W - pad.right} y1={py} y2={py} stroke="#e7ece9" strokeWidth={1} />
                  <text
                    x={pad.left - 8}
                    y={py + 3.5}
                    textAnchor="end"
                    fontSize={10.5}
                    fontFamily="IBM Plex Mono, monospace"
                    fill="#5c6c66"
                  >
                    {fmtNum(yt, 3)}
                  </text>
                </g>
              );
            })}

            {/* Vertical log grid lines */}
            {xTicks.map((xt, idx) => {
              const px = xScale(xt);
              if (px < pad.left - 1 || px > W - pad.right + 1) return null;
              return (
                <g key={idx}>
                  <line x1={px} x2={px} y1={pad.top} y2={H - pad.bottom} stroke="#eef2f0" strokeWidth={1} />
                  <text
                    x={px}
                    y={H - pad.bottom + 16}
                    textAnchor="middle"
                    fontSize={10.5}
                    fontFamily="IBM Plex Mono, monospace"
                    fill="#5c6c66"
                  >
                    {fmtNum(xt, 2)}
                  </text>
                </g>
              );
            })}

            {/* Plot frame */}
            <rect
              x={pad.left}
              y={pad.top}
              width={plotW}
              height={plotH}
              fill="none"
              stroke="#b7c4be"
              strokeWidth={1}
            />

            {/* LOD vertical marker */}
            {limits.lodConc !== null && limits.lodConc > 0 && xScale(limits.lodConc) >= pad.left && xScale(limits.lodConc) <= W - pad.right && (
              <g>
                <line
                  x1={xScale(limits.lodConc)}
                  x2={xScale(limits.lodConc)}
                  y1={pad.top}
                  y2={H - pad.bottom}
                  stroke="#a65d07"
                  strokeWidth={1.2}
                  strokeDasharray="4 3"
                />
                <text
                  x={xScale(limits.lodConc) + 4}
                  y={pad.top + 12}
                  fontSize={9.5}
                  fontWeight={600}
                  fontFamily="IBM Plex Mono, monospace"
                  fill="#a65d07"
                >
                  LOD {fmtNum(limits.lodConc, 2)}
                </text>
              </g>
            )}

            {/* EC50 marker */}
            {fit.trueEc50 !== null && xScale(fit.trueEc50) >= pad.left && xScale(fit.trueEc50) <= W - pad.right && (
              <g>
                <line
                  x1={xScale(fit.trueEc50)}
                  x2={xScale(fit.trueEc50)}
                  y1={pad.top}
                  y2={H - pad.bottom}
                  stroke="#0b6b6b"
                  strokeOpacity={0.45}
                  strokeWidth={1}
                  strokeDasharray="2 3"
                />
                <text
                  x={xScale(fit.trueEc50) + 4}
                  y={H - pad.bottom - 6}
                  fontSize={9.5}
                  fontWeight={600}
                  fontFamily="IBM Plex Mono, monospace"
                  fill="#0b6b6b"
                >
                  EC50 {fmtNum(fit.trueEc50, 3)}
                </text>
              </g>
            )}

            {/* Fitted curve */}
            {curvePath && (
              <path d={curvePath} fill="none" stroke="#0b6b6b" strokeWidth={2.2} strokeLinejoin="round" />
            )}

            {/* Hovered sample crosshair projection */}
            {hoveredSample && hoveredSample.interpolatedConc !== null && hoveredSample.interpolatedConc > 0 && (
              <g>
                <line
                  x1={pad.left}
                  x2={xScale(hoveredSample.interpolatedConc)}
                  y1={yScale(hoveredSample.meanSignal)}
                  y2={yScale(hoveredSample.meanSignal)}
                  stroke="#b82c1e"
                  strokeWidth={1.2}
                  strokeDasharray="3 3"
                />
                <line
                  x1={xScale(hoveredSample.interpolatedConc)}
                  x2={xScale(hoveredSample.interpolatedConc)}
                  y1={yScale(hoveredSample.meanSignal)}
                  y2={H - pad.bottom}
                  stroke="#b82c1e"
                  strokeWidth={1.2}
                  strokeDasharray="3 3"
                />
                <circle
                  cx={xScale(hoveredSample.interpolatedConc)}
                  cy={yScale(hoveredSample.meanSignal)}
                  r={5.5}
                  fill="#b82c1e"
                  stroke="#ffffff"
                  strokeWidth={1.5}
                />
                <text
                  x={Math.min(W - pad.right - 90, xScale(hoveredSample.interpolatedConc) + 8)}
                  y={Math.max(pad.top + 14, yScale(hoveredSample.meanSignal) - 8)}
                  fontSize={10}
                  fontWeight={700}
                  fontFamily="IBM Plex Mono, monospace"
                  fill="#b82c1e"
                >
                  {hoveredSample.sampleId}: {fmtNum(hoveredSample.interpolatedConc, 3)}
                </text>
              </g>
            )}

            {/* Standard replicate points */}
            {stdPoints.map((pt) => {
              const cx = xScale(pt.x);
              const cy = yScale(pt.y);
              const isHighlighted = hoveredWellIds.has(pt.wellId);
              return (
                <g
                  key={pt.wellId}
                  style={{ cursor: "pointer" }}
                  onMouseEnter={() => onHoverWellIds([pt.wellId])}
                  onMouseLeave={() => onHoverWellIds([])}
                >
                  <title>{`${pt.wellId} (${pt.levelId}) | Conc=${pt.x} | Signal=${pt.y.toFixed(4)}${pt.excluded ? " [EXCLUDED]" : ""}`}</title>
                  {pt.excluded ? (
                    <>
                      <circle cx={cx} cy={cy} r={4.5} fill="#ffffff" stroke="#b82c1e" strokeWidth={1.5} />
                      <line x1={cx - 3} y1={cy - 3} x2={cx + 3} y2={cy + 3} stroke="#b82c1e" strokeWidth={1.4} />
                      <line x1={cx + 3} y1={cy - 3} x2={cx - 3} y2={cy + 3} stroke="#b82c1e" strokeWidth={1.4} />
                    </>
                  ) : (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isHighlighted ? 5.8 : 4}
                      fill={isHighlighted ? "#101917" : "#0b6b6b"}
                      fillOpacity={isHighlighted ? 1 : 0.82}
                      stroke="#ffffff"
                      strokeWidth={1.2}
                    />
                  )}
                </g>
              );
            })}

            {/* Axis Titles */}
            <text
              x={pad.left + plotW / 2}
              y={H - 8}
              textAnchor="middle"
              fontSize={11}
              fontWeight={600}
              fontFamily="IBM Plex Sans, sans-serif"
              fill="#313f3a"
            >
              Concentration ({settings.concUnit}, log10 scale)
            </text>
            <text
              x={14}
              y={pad.top + plotH / 2}
              textAnchor="middle"
              fontSize={11}
              fontWeight={600}
              fontFamily="IBM Plex Sans, sans-serif"
              fill="#313f3a"
              transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
            >
              Signal ({settings.signalUnit}{settings.subtractBlank ? ", blank-sub" : ""})
            </text>
          </svg>
        ) : (
          <svg
            className="chart-svg"
            viewBox={`0 0 ${W} ${H}`}
            xmlns="http://www.w3.org/2000/svg"
            role="img"
            aria-label="Standard back-calculation percent recovery plot"
          >
            <rect x={0} y={0} width={W} height={H} fill="#ffffff" />
            {/* Acceptable recovery band */}
            <rect
              x={pad.left}
              y={recScale(settings.recoveryMaxPct)}
              width={plotW}
              height={Math.max(0, recScale(settings.recoveryMinPct) - recScale(settings.recoveryMaxPct))}
              fill="#197449"
              fillOpacity={0.08}
            />
            {[60, 80, 100, 120, 140].map((v) => {
              const py = recScale(v);
              return (
                <g key={v}>
                  <line
                    x1={pad.left}
                    x2={W - pad.right}
                    y1={py}
                    y2={py}
                    stroke={v === 100 ? "#687a73" : "#e3e9e6"}
                    strokeDasharray={v === 80 || v === 120 ? "4 3" : undefined}
                    strokeWidth={v === 100 ? 1.2 : 1}
                  />
                  <text
                    x={pad.left - 8}
                    y={py + 3.5}
                    textAnchor="end"
                    fontSize={10.5}
                    fontFamily="IBM Plex Mono, monospace"
                    fill="#5c6c66"
                  >
                    {v}%
                  </text>
                </g>
              );
            })}
            <rect x={pad.left} y={pad.top} width={plotW} height={plotH} fill="none" stroke="#b7c4be" strokeWidth={1} />

            {nonZeroStds.map((s) => {
              if (s.recoveryPct === null) return null;
              const cx = xScale(s.nominalConc);
              const cy = recScale(s.recoveryPct);
              const color = s.passRecovery ? "#197449" : "#b82c1e";
              return (
                <g
                  key={s.levelId}
                  style={{ cursor: "pointer" }}
                  onMouseEnter={() => onHoverWellIds(s.wellIds)}
                  onMouseLeave={() => onHoverWellIds([])}
                >
                  <title>{`${s.levelId} (${s.nominalConc}): ${s.recoveryPct.toFixed(1)}% recovery, CV=${s.cvPct?.toFixed(1) ?? "-"}%`}</title>
                  <line x1={cx} x2={cx} y1={recScale(100)} y2={cy} stroke={color} strokeWidth={1.6} strokeOpacity={0.55} />
                  <circle cx={cx} cy={cy} r={5} fill={color} stroke="#ffffff" strokeWidth={1.3} />
                  <text
                    x={cx}
                    y={s.recoveryPct < 100 ? cy + 15 : cy - 8}
                    textAnchor="middle"
                    fontSize={9.5}
                    fontFamily="IBM Plex Mono, monospace"
                    fill={color}
                    fontWeight={600}
                  >
                    {s.recoveryPct.toFixed(0)}%
                  </text>
                </g>
              );
            })}

            {xTicks.map((xt, idx) => {
              const px = xScale(xt);
              if (px < pad.left - 1 || px > W - pad.right + 1) return null;
              return (
                <text
                  key={idx}
                  x={px}
                  y={H - pad.bottom + 16}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontFamily="IBM Plex Mono, monospace"
                  fill="#5c6c66"
                >
                  {fmtNum(xt, 2)}
                </text>
              );
            })}

            <text
              x={pad.left + plotW / 2}
              y={H - 8}
              textAnchor="middle"
              fontSize={11}
              fontWeight={600}
              fontFamily="IBM Plex Sans, sans-serif"
              fill="#313f3a"
            >
              Nominal Standard Concentration ({settings.concUnit}, log10)
            </text>
            <text
              x={16}
              y={pad.top + plotH / 2}
              textAnchor="middle"
              fontSize={11}
              fontWeight={600}
              fontFamily="IBM Plex Sans, sans-serif"
              fill="#313f3a"
              transform={`rotate(-90 16 ${pad.top + plotH / 2})`}
            >
              Back-Calc Recovery (%)
            </text>
          </svg>
        )}
      </div>

      {/* Fitted parameter readout strip */}
      <div className="params-grid" style={{ marginTop: 8 }}>
        <div className="param-cell">
          <div className="param-cell-label">Bottom (A)</div>
          <div className="param-cell-val">{fmtNum(fit.params.bottom, 4)}</div>
        </div>
        <div className="param-cell">
          <div className="param-cell-label">Top (D)</div>
          <div className="param-cell-val">{fmtNum(fit.params.top, 4)}</div>
        </div>
        <div className="param-cell">
          <div className="param-cell-label">{fit.fittedModel === "linear" ? "Slope (m)" : "EC50"}</div>
          <div className="param-cell-val">
            {fit.fittedModel === "linear"
              ? fmtNum(fit.params.slope ?? null, 4)
              : `${fmtNum(fit.trueEc50, 3)} ${settings.concUnit}`}
          </div>
        </div>
        <div className="param-cell">
          <div className="param-cell-label">
            {fit.fittedModel === "5pl" ? "Hill (B) / Asym (G)" : fit.fittedModel === "4pl" ? "Hill Slope (B)" : "Intercept (b)"}
          </div>
          <div className="param-cell-val">
            {fit.fittedModel === "5pl"
              ? `${fmtNum(fit.params.hill, 3)} / ${fmtNum(fit.params.asymmetry, 3)}`
              : fit.fittedModel === "4pl"
                ? fmtNum(fit.params.hill, 3)
                : fmtNum(fit.params.intercept ?? null, 4)}
          </div>
        </div>
        <div className="param-cell">
          <div className="param-cell-label">LOD (3.3 SD)</div>
          <div className="param-cell-val">
            {limits.lodConc !== null ? `${fmtNum(limits.lodConc, 3)} ${settings.concUnit}` : "-"}
          </div>
        </div>
        <div className="param-cell">
          <div className="param-cell-label">LOQ (10 SD)</div>
          <div className="param-cell-val">
            {limits.loqConc !== null ? `${fmtNum(limits.loqConc, 3)} ${settings.concUnit}` : "-"}
          </div>
        </div>
        <div className="param-cell">
          <div className="param-cell-label">LLOQ / ULOQ</div>
          <div className="param-cell-val">
            {limits.lloq !== null && limits.uloq !== null
              ? `${fmtNum(limits.lloq, 2)}..${fmtNum(limits.uloq, 2)}`
              : "-"}
          </div>
        </div>
        <div className="param-cell">
          <div className="param-cell-label">R^2 / RMSE</div>
          <div className="param-cell-val">
            {fit.rSquared.toFixed(4)} / {fmtNum(fit.rmse, 3)}
          </div>
        </div>
      </div>

      {/* Model comparison cards */}
      <div className="model-compare">
        {(["4pl", "5pl", "linear"] as CurveModel[]).map((m) => {
          const cf = comparisons[m];
          const isBest = bestAiccModel === m && !cf.usedFallback;
          const isSelected = settings.model === m;
          return (
            <button
              type="button"
              key={m}
              className={`model-card${isSelected ? " active" : ""}`}
              onClick={() => onSelectModel(m)}
            >
              <div className="model-card-head">
                <span>{m.toUpperCase()}</span>
                {isBest && <span className="badge badge-pass">Best AICc</span>}
                {cf.usedFallback && <span className="badge badge-warn">Fallback</span>}
              </div>
              <div className="model-card-stats">
                <span>R^2 {cf.rSquared.toFixed(4)}</span>
                <span>RMSE {fmtNum(cf.rmse, 3)}</span>
                <span>AICc {Number.isFinite(cf.aicc) ? cf.aicc.toFixed(1) : "-"}</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
