import { evalCurve, fitDoseResponse, invertCurve, type FitPoint } from "./curveFit";
import type {
  AnalysisSettings,
  CurveModel,
  DetectionLimits,
  FitResult,
  PlateAnalysis,
  RangeStatus,
  SampleResultRow,
  StandardPointSummary,
  WellData,
} from "./types";

function mean(vals: number[]): number {
  if (vals.length === 0) return 0;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

function sampleSd(vals: number[]): number {
  if (vals.length < 2) return 0;
  const m = mean(vals);
  const v = vals.reduce((acc, x) => acc + (x - m) * (x - m), 0) / (vals.length - 1);
  return Math.sqrt(v);
}

function pctCv(vals: number[]): number | null {
  if (vals.length < 2) return null;
  const m = mean(vals);
  if (Math.abs(m) < 1e-9) return null;
  return (sampleSd(vals) / Math.abs(m)) * 100;
}

export function isEdgeWell(row: number, col: number): boolean {
  return row === 0 || row === 7 || col === 0 || col === 11;
}

export function analyzePlate(wells: WellData[], settings: AnalysisSettings): PlateAnalysis {
  // 1. Blank wells (active, non-excluded, numeric signal)
  const blankWells = wells.filter(
    (w) => w.role === "blank" && !w.excluded && w.signal !== null && Number.isFinite(w.signal),
  );
  const zeroStdWells = wells.filter(
    (w) =>
      w.role === "standard" &&
      !w.excluded &&
      w.concentration === 0 &&
      w.signal !== null &&
      Number.isFinite(w.signal),
  );
  const blankPool = blankWells.length > 0 ? blankWells : zeroStdWells;
  const rawBlankSignals = blankPool.map((w) => w.signal as number);
  const rawBlankMean = rawBlankSignals.length > 0 ? mean(rawBlankSignals) : null;
  const rawBlankSd = rawBlankSignals.length >= 2 ? sampleSd(rawBlankSignals) : null;

  const blankOffset = settings.subtractBlank && rawBlankMean !== null ? rawBlankMean : 0;
  const effSignal = (w: WellData): number | null => {
    if (w.signal === null || !Number.isFinite(w.signal)) return null;
    return w.signal - blankOffset;
  };

  // 2. Collect standard fit points (all active standard wells + blank wells as conc=0 if no 0-conc std)
  const stdWells = wells.filter(
    (w) => w.role === "standard" && w.concentration !== null && w.concentration >= 0,
  );
  const activeStdPoints: FitPoint[] = [];
  for (const w of stdWells) {
    if (w.excluded) continue;
    const y = effSignal(w);
    if (y === null || w.concentration === null) continue;
    activeStdPoints.push({ x: w.concentration, y });
  }
  const hasZeroStd = activeStdPoints.some((p) => p.x === 0);
  if (!hasZeroStd && blankWells.length > 0) {
    for (const bw of blankWells) {
      const y = effSignal(bw);
      if (y !== null) activeStdPoints.push({ x: 0, y });
    }
  }

  // 3. Fit primary model and comparison models
  const models: CurveModel[] = ["4pl", "5pl", "linear"];
  const comparisons = {} as Record<CurveModel, FitResult>;
  for (const m of models) {
    comparisons[m] = fitDoseResponse(activeStdPoints, m, settings.weighting);
  }
  const fit = comparisons[settings.model];

  // 4. Summarize standards by nominal concentration
  const stdGroups = new Map<number, WellData[]>();
  for (const w of stdWells) {
    const c = w.concentration as number;
    const arr = stdGroups.get(c) ?? [];
    arr.push(w);
    stdGroups.set(c, arr);
  }

  const wellFlags: Record<string, "PASS" | "WARN" | "FAIL" | "EXCLUDED" | "NONE"> = {};
  for (const w of wells) {
    if (w.excluded) wellFlags[w.id] = "EXCLUDED";
    else wellFlags[w.id] = "NONE";
  }

  const sortedConcs = Array.from(stdGroups.keys()).sort((a, b) => b - a);
  const standards: StandardPointSummary[] = [];

  for (const conc of sortedConcs) {
    const group = stdGroups.get(conc)!;
    const active = group.filter((w) => !w.excluded && effSignal(w) !== null);
    const excluded = group.filter((w) => w.excluded);
    const ys = active.map((w) => effSignal(w) as number);
    const mSig = ys.length > 0 ? mean(ys) : 0;
    const sdSig = ys.length >= 2 ? sampleSd(ys) : 0;
    const cv = pctCv(ys);
    const pred = evalCurve(fit.fittedModel, fit.params, conc);
    const backConc = ys.length > 0 && conc > 0 ? invertCurve(fit.fittedModel, fit.params, mSig) : null;
    const recPct = backConc !== null && conc > 0 ? (backConc / conc) * 100 : null;

    const passCv = cv === null ? true : cv <= settings.cvThresholdPct;
    const passRec =
      conc === 0
        ? true
        : recPct !== null && recPct >= settings.recoveryMinPct && recPct <= settings.recoveryMaxPct;

    let status: "PASS" | "WARN" | "FAIL" = "PASS";
    if (ys.length === 0 || !passRec) status = "FAIL";
    else if (!passCv) status = "WARN";

    const levelId = group[0]?.sampleId || `STD-${conc}`;
    standards.push({
      levelId,
      nominalConc: conc,
      wellIds: group.map((w) => w.id),
      activeWellIds: active.map((w) => w.id),
      excludedWellIds: excluded.map((w) => w.id),
      meanSignal: mSig,
      sdSignal: sdSig,
      cvPct: cv,
      backCalcConc: backConc,
      recoveryPct: recPct,
      predictedSignal: pred,
      residual: mSig - pred,
      passRecovery: passRec,
      passCv,
      status,
    });

    for (const w of active) {
      wellFlags[w.id] = status;
    }
  }

  // 5. Compute ICH Q2(R1) LOB/LOD/LOQ and empirical LLOQ/ULOQ
  const blankEffMean = rawBlankMean !== null ? rawBlankMean - blankOffset : null;
  const dirSign = fit.direction === "ascending" ? 1 : -1;

  const lobSignal =
    blankEffMean !== null && rawBlankSd !== null ? blankEffMean + dirSign * 1.645 * rawBlankSd : null;
  const lodSignal =
    blankEffMean !== null && rawBlankSd !== null ? blankEffMean + dirSign * 3.3 * rawBlankSd : null;
  const loqSignal =
    blankEffMean !== null && rawBlankSd !== null ? blankEffMean + dirSign * 10.0 * rawBlankSd : null;

  const lodConc = lodSignal !== null ? invertCurve(fit.fittedModel, fit.params, lodSignal) : null;
  const loqConc = loqSignal !== null ? invertCurve(fit.fittedModel, fit.params, loqSignal) : null;

  const passingNonZeroStds = standards
    .filter((s) => s.nominalConc > 0 && s.passRecovery && s.passCv)
    .map((s) => s.nominalConc);
  const allNonZeroStds = standards.filter((s) => s.nominalConc > 0).map((s) => s.nominalConc);

  const lloq =
    passingNonZeroStds.length > 0
      ? Math.min(...passingNonZeroStds)
      : allNonZeroStds.length > 0
        ? Math.min(...allNonZeroStds)
        : null;
  const uloq =
    passingNonZeroStds.length > 0
      ? Math.max(...passingNonZeroStds)
      : allNonZeroStds.length > 0
        ? Math.max(...allNonZeroStds)
        : null;

  const limits: DetectionLimits = {
    blankCount: rawBlankSignals.length,
    blankMean: blankEffMean,
    blankSd: rawBlankSd,
    lobSignal,
    lodSignal,
    loqSignal,
    lodConc,
    loqConc,
    lloq,
    uloq,
  };

  for (const bw of blankWells) {
    if (!bw.excluded) wellFlags[bw.id] = "PASS";
  }

  // 6. Back-calculate QC controls and unknown samples grouped by (role + sampleId)
  const sampleGroups = new Map<string, WellData[]>();
  for (const w of wells) {
    if (w.role !== "qc" && w.role !== "unknown") continue;
    const key = `${w.role}::${w.sampleId || w.id}`;
    const arr = sampleGroups.get(key) ?? [];
    arr.push(w);
    sampleGroups.set(key, arr);
  }

  const samples: SampleResultRow[] = [];
  for (const [, group] of sampleGroups) {
    const role = group[0].role as "qc" | "unknown";
    const sampleId = group[0].sampleId || group[0].id;
    const dilution = group[0].dilution > 0 ? group[0].dilution : 1;
    const nominalConc = role === "qc" ? group[0].concentration : null;

    const active = group.filter((w) => !w.excluded && effSignal(w) !== null);
    const excluded = group.filter((w) => w.excluded);
    const ys = active.map((w) => effSignal(w) as number);
    const mSig = ys.length > 0 ? mean(ys) : 0;
    const sdSig = ys.length >= 2 ? sampleSd(ys) : 0;
    const cv = pctCv(ys);

    const interp = ys.length > 0 ? invertCurve(fit.fittedModel, fit.params, mSig) : null;
    const finalConc = interp !== null ? interp * dilution : null;

    let rangeStatus: RangeStatus = "OK";
    if (ys.length === 0 || interp === null) {
      // Distinguish saturated high vs below low asymptote using curve direction
      const span = fit.params.top - fit.params.bottom;
      if (ys.length > 0 && Math.abs(span) > 1e-9) {
        const frac = (mSig - fit.params.bottom) / span;
        if (frac <= 0) rangeStatus = "BELOW_LLOQ";
        else if (frac >= 1) rangeStatus = "ABOVE_ULOQ";
        else rangeStatus = "OUT_OF_RANGE";
      } else {
        rangeStatus = "OUT_OF_RANGE";
      }
    } else if (lloq !== null && interp < lloq) {
      rangeStatus = "BELOW_LLOQ";
    } else if (uloq !== null && interp > uloq) {
      rangeStatus = "ABOVE_ULOQ";
    }

    const flags: string[] = [];
    if (ys.length === 0) flags.push("All replicates excluded");
    if (cv !== null && cv > settings.cvThresholdPct) {
      flags.push(`High %CV (${cv.toFixed(1)}% > ${settings.cvThresholdPct}%)`);
    }
    if (rangeStatus === "BELOW_LLOQ") flags.push("< LLOQ");
    if (rangeStatus === "ABOVE_ULOQ") flags.push("> ULOQ");
    if (rangeStatus === "OUT_OF_RANGE") flags.push("Outside curve asymptote");

    let qcRecoveryPct: number | null = null;
    if (role === "qc" && nominalConc !== null && nominalConc > 0 && finalConc !== null) {
      qcRecoveryPct = (finalConc / nominalConc) * 100;
      if (qcRecoveryPct < settings.recoveryMinPct || qcRecoveryPct > settings.recoveryMaxPct) {
        flags.push(`QC recovery ${qcRecoveryPct.toFixed(1)}%`);
      }
    }

    let qcStatus: "PASS" | "WARN" | "FAIL" = "PASS";
    const hasHardFail =
      ys.length === 0 ||
      rangeStatus === "OUT_OF_RANGE" ||
      rangeStatus === "ABOVE_ULOQ" ||
      (role === "qc" &&
        (qcRecoveryPct === null ||
          qcRecoveryPct < settings.recoveryMinPct ||
          qcRecoveryPct > settings.recoveryMaxPct));
    const hasWarn =
      rangeStatus === "BELOW_LLOQ" || (cv !== null && cv > settings.cvThresholdPct);

    if (hasHardFail) qcStatus = "FAIL";
    else if (hasWarn) qcStatus = "WARN";

    samples.push({
      sampleId,
      role,
      wellIds: group.map((w) => w.id),
      activeWellIds: active.map((w) => w.id),
      excludedWellIds: excluded.map((w) => w.id),
      dilution,
      nominalConc,
      meanSignal: mSig,
      sdSignal: sdSig,
      cvPct: cv,
      interpolatedConc: interp,
      finalConc,
      qcRecoveryPct,
      rangeStatus,
      qcStatus,
      flags,
    });

    for (const w of active) {
      wellFlags[w.id] = qcStatus;
    }
  }

  // Sort: QC controls first, then unknowns alphabetically/naturally
  samples.sort((a, b) => {
    if (a.role !== b.role) return a.role === "qc" ? -1 : 1;
    return a.sampleId.localeCompare(b.sampleId, undefined, { numeric: true });
  });

  // 7. Edge-well drift diagnostic across active unknown wells
  const edgeVals = wells
    .filter((w) => w.role === "unknown" && !w.excluded && effSignal(w) !== null && isEdgeWell(w.row, w.col))
    .map((w) => effSignal(w) as number);
  const innerVals = wells
    .filter((w) => w.role === "unknown" && !w.excluded && effSignal(w) !== null && !isEdgeWell(w.row, w.col))
    .map((w) => effSignal(w) as number);
  const edgeDriftPct =
    edgeVals.length >= 4 && innerVals.length >= 4 && Math.abs(mean(innerVals)) > 1e-6
      ? ((mean(edgeVals) - mean(innerVals)) / Math.abs(mean(innerVals))) * 100
      : null;

  const activeWells = wells.filter((w) => w.role !== "empty" && !w.excluded && w.signal !== null).length;
  const excludedWells = wells.filter((w) => w.excluded).length;
  const nonZeroStds = standards.filter((s) => s.nominalConc > 0);
  const standardsPassed = nonZeroStds.filter((s) => s.status === "PASS").length;

  return {
    fit,
    comparisons,
    limits,
    standards,
    samples,
    wellFlags,
    summary: {
      activeWells,
      excludedWells,
      standardsPassed,
      standardsTotal: nonZeroStds.length,
      samplesPassed: samples.filter((s) => s.qcStatus === "PASS").length,
      samplesWarn: samples.filter((s) => s.qcStatus === "WARN").length,
      samplesFail: samples.filter((s) => s.qcStatus === "FAIL").length,
      edgeDriftPct,
    },
  };
}
