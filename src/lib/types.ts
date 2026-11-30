export type WellRole = "empty" | "blank" | "standard" | "qc" | "unknown";

export type CurveModel = "4pl" | "5pl" | "linear";

export type WeightingMode = "none" | "1/y" | "1/y2";

export type PlateViewMode = "heatmap" | "roles" | "qc";

export interface WellData {
  id: string; // "A1" .. "H12"
  row: number; // 0..7
  col: number; // 0..11
  signal: number | null;
  role: WellRole;
  sampleId: string;
  concentration: number | null; // Known conc for standards/QC
  dilution: number; // >= 1, applied to unknowns
  excluded: boolean;
}

export interface AnalysisSettings {
  model: CurveModel;
  weighting: WeightingMode;
  subtractBlank: boolean;
  cvThresholdPct: number; // default 15
  recoveryMinPct: number; // default 80
  recoveryMaxPct: number; // default 120
  concUnit: string;
  signalUnit: string;
}

export interface CurveParams {
  bottom: number;
  top: number;
  ec50: number; // inflection C for 4PL/5PL; trueEC50 reported separately
  hill: number; // B > 0
  asymmetry: number; // G > 0 (1 for 4PL)
  slope?: number; // linear m
  intercept?: number; // linear b
}

export interface FitResult {
  requestedModel: CurveModel;
  fittedModel: CurveModel;
  usedFallback: boolean;
  fallbackReason: string | null;
  converged: boolean;
  iterations: number;
  direction: "ascending" | "descending";
  params: CurveParams;
  trueEc50: number | null;
  rSquared: number;
  weightedSsr: number;
  rmse: number;
  aicc: number;
  nPoints: number;
  weighting: WeightingMode;
}

export interface StandardPointSummary {
  levelId: string;
  nominalConc: number;
  wellIds: string[];
  activeWellIds: string[];
  excludedWellIds: string[];
  meanSignal: number;
  sdSignal: number;
  cvPct: number | null;
  backCalcConc: number | null;
  recoveryPct: number | null;
  predictedSignal: number;
  residual: number;
  passRecovery: boolean;
  passCv: boolean;
  status: "PASS" | "WARN" | "FAIL";
}

export type RangeStatus = "OK" | "BELOW_LLOQ" | "ABOVE_ULOQ" | "OUT_OF_RANGE";

export interface SampleResultRow {
  sampleId: string;
  role: "qc" | "unknown";
  wellIds: string[];
  activeWellIds: string[];
  excludedWellIds: string[];
  dilution: number;
  nominalConc: number | null; // for QC controls
  meanSignal: number;
  sdSignal: number;
  cvPct: number | null;
  interpolatedConc: number | null;
  finalConc: number | null;
  qcRecoveryPct: number | null;
  rangeStatus: RangeStatus;
  qcStatus: "PASS" | "WARN" | "FAIL";
  flags: string[];
}

export interface DetectionLimits {
  blankCount: number;
  blankMean: number | null;
  blankSd: number | null;
  lobSignal: number | null;
  lodSignal: number | null;
  loqSignal: number | null;
  lodConc: number | null;
  loqConc: number | null;
  lloq: number | null;
  uloq: number | null;
}

export interface PlateAnalysis {
  fit: FitResult;
  comparisons: Record<CurveModel, FitResult>;
  limits: DetectionLimits;
  standards: StandardPointSummary[];
  samples: SampleResultRow[];
  wellFlags: Record<string, "PASS" | "WARN" | "FAIL" | "EXCLUDED" | "NONE">;
  summary: {
    activeWells: number;
    excludedWells: number;
    standardsPassed: number;
    standardsTotal: number;
    samplesPassed: number;
    samplesWarn: number;
    samplesFail: number;
    edgeDriftPct: number | null;
  };
}

export interface PlateDataset {
  id: string;
  name: string;
  description: string;
  sourceLabel: string;
  sourceHash: string;
  loadedAt: string;
  settings: AnalysisSettings;
  wells: WellData[];
}
