import type { CurveModel, CurveParams, FitResult, WeightingMode } from "./types";

export interface FitPoint {
  x: number; // concentration >= 0
  y: number; // response signal
}

const EPS = 1e-12;

export function evalCurve(model: CurveModel, params: CurveParams, x: number): number {
  if (model === "linear") {
    const m = params.slope ?? 0;
    const b = params.intercept ?? 0;
    return m * x + b;
  }
  const { bottom, top, ec50, hill, asymmetry } = params;
  const g = model === "4pl" ? 1 : asymmetry;
  if (x <= 0) return bottom;
  const ratio = ec50 / x;
  // Guard overflow on extreme ratios
  const logTerm = hill * Math.log(Math.max(ratio, 1e-30));
  if (logTerm > 60) return bottom;
  if (logTerm < -60) return top;
  const denom = Math.pow(1 + Math.exp(logTerm), g);
  return bottom + (top - bottom) / denom;
}

export function invertCurve(model: CurveModel, params: CurveParams, y: number): number | null {
  if (!Number.isFinite(y)) return null;
  if (model === "linear") {
    const m = params.slope ?? 0;
    const b = params.intercept ?? 0;
    if (Math.abs(m) < EPS) return null;
    const x = (y - b) / m;
    return Number.isFinite(x) && x >= 0 ? x : null;
  }

  const { bottom, top, ec50, hill, asymmetry } = params;
  const g = model === "4pl" ? 1 : asymmetry;
  const span = top - bottom;
  if (Math.abs(span) < EPS || ec50 <= 0 || hill <= 0 || g <= 0) return null;

  const frac = (y - bottom) / span;
  // Strictly inside open interval (0, 1) to invert logistic curve
  if (frac <= 1e-9 || frac >= 1 - 1e-9) return null;

  const u = 1 / frac; // > 1
  const inner = Math.pow(u, 1 / g) - 1;
  if (!Number.isFinite(inner) || inner <= 0) return null;
  const x = ec50 / Math.pow(inner, 1 / hill);
  return Number.isFinite(x) && x >= 0 ? x : null;
}

export function computeTrueEc50(model: CurveModel, params: CurveParams): number | null {
  if (model === "linear") return null;
  const { ec50, hill, asymmetry } = params;
  if (ec50 <= 0 || hill <= 0) return null;
  if (model === "4pl") return ec50;
  const inner = Math.pow(2, 1 / asymmetry) - 1;
  if (inner <= 0) return null;
  return ec50 / Math.pow(inner, 1 / hill);
}

function pointWeight(y: number, mode: WeightingMode, yFloor: number): number {
  if (mode === "none") return 1;
  const denom = Math.max(Math.abs(y), yFloor);
  if (mode === "1/y") return 1 / denom;
  return 1 / (denom * denom);
}

function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-14) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const diag = M[col][col];
    for (let c = col; c <= n; c++) M[col][c] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

function computeStats(
  points: FitPoint[],
  model: CurveModel,
  params: CurveParams,
  weighting: WeightingMode,
  yFloor: number,
  kParams: number,
) {
  const n = points.length;
  let ssrUnweighted = 0;
  let ssrWeighted = 0;
  let yMean = 0;
  for (const p of points) yMean += p.y;
  yMean /= Math.max(n, 1);

  let sst = 0;
  for (const p of points) {
    const yhat = evalCurve(model, params, p.x);
    const resid = p.y - yhat;
    const w = pointWeight(p.y, weighting, yFloor);
    ssrUnweighted += resid * resid;
    ssrWeighted += w * resid * resid;
    sst += (p.y - yMean) * (p.y - yMean);
  }
  const rSquared = sst > EPS ? Math.max(0, 1 - ssrUnweighted / sst) : 0;
  const rmse = Math.sqrt(ssrUnweighted / Math.max(n, 1));
  const safeSsr = Math.max(ssrWeighted, 1e-30);
  const aicc =
    n > kParams + 1
      ? n * Math.log(safeSsr / n) + 2 * kParams + (2 * kParams * (kParams + 1)) / (n - kParams - 1)
      : n * Math.log(safeSsr / Math.max(n, 1)) + 2 * kParams;

  return { rSquared, ssrWeighted, rmse, aicc };
}

export function fitLinear(
  points: FitPoint[],
  weighting: WeightingMode = "none",
  requestedModel: CurveModel = "linear",
  usedFallback = false,
  fallbackReason: string | null = null,
): FitResult {
  const n = points.length;
  const posAbs = points.map((p) => Math.abs(p.y)).filter((v) => v > 1e-6);
  const yFloor = posAbs.length > 0 ? Math.min(...posAbs) * 0.25 : 0.01;

  if (n < 2) {
    const y0 = points[0]?.y ?? 0;
    const params: CurveParams = {
      bottom: y0,
      top: y0,
      ec50: 1,
      hill: 1,
      asymmetry: 1,
      slope: 0,
      intercept: y0,
    };
    return {
      requestedModel,
      fittedModel: "linear",
      usedFallback,
      fallbackReason: fallbackReason ?? "Insufficient standard points for regression",
      converged: false,
      iterations: 0,
      direction: "ascending",
      params,
      trueEc50: null,
      rSquared: 0,
      weightedSsr: 0,
      rmse: 0,
      aicc: Infinity,
      nPoints: n,
      weighting,
    };
  }

  let sw = 0;
  let swx = 0;
  let swy = 0;
  let swxx = 0;
  let swxy = 0;

  for (const p of points) {
    const w = pointWeight(p.y, weighting, yFloor);
    sw += w;
    swx += w * p.x;
    swy += w * p.y;
    swxx += w * p.x * p.x;
    swxy += w * p.x * p.y;
  }

  const det = sw * swxx - swx * swx;
  const slope = Math.abs(det) > EPS ? (sw * swxy - swx * swy) / det : 0;
  const intercept = Math.abs(sw) > EPS ? (swy - slope * swx) / sw : 0;

  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const params: CurveParams = {
    bottom: Math.min(...ys),
    top: Math.max(...ys),
    ec50: (Math.min(...xs) + Math.max(...xs)) / 2 || 1,
    hill: 1,
    asymmetry: 1,
    slope,
    intercept,
  };

  const stats = computeStats(points, "linear", params, weighting, yFloor, 2);
  return {
    requestedModel,
    fittedModel: "linear",
    usedFallback,
    fallbackReason,
    converged: Math.abs(det) > EPS,
    iterations: 1,
    direction: slope >= 0 ? "ascending" : "descending",
    params,
    trueEc50: null,
    rSquared: stats.rSquared,
    weightedSsr: stats.ssrWeighted,
    rmse: stats.rmse,
    aicc: stats.aicc,
    nPoints: n,
    weighting,
  };
}

// Reparameterized vector for LM:
// 4PL: [bottom, top, logEc50, logHill]
// 5PL: [bottom, top, logEc50, logHill, logAsym]
function unpackParams(theta: number[], is5pl: boolean): CurveParams {
  return {
    bottom: theta[0],
    top: theta[1],
    ec50: Math.exp(clamp(theta[2], -25, 25)),
    hill: Math.exp(clamp(theta[3], -3.5, 3.0)), // hill in [0.03, 20]
    asymmetry: is5pl ? Math.exp(clamp(theta[4], -2.5, 2.5)) : 1, // G in [0.08, 12]
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function runLevenbergMarquardt(
  points: FitPoint[],
  initTheta: number[],
  is5pl: boolean,
  weighting: WeightingMode,
  yFloor: number,
  logEc50Bounds: [number, number],
  maxIter = 180,
): { theta: number[]; cost: number; converged: boolean; iterations: number } {
  const model: CurveModel = is5pl ? "5pl" : "4pl";
  const k = initTheta.length;
  const n = points.length;
  const sqrtWeights = points.map((p) => Math.sqrt(pointWeight(p.y, weighting, yFloor)));

  const boundTheta = (t: number[]): number[] => {
    const out = [...t];
    out[2] = clamp(out[2], logEc50Bounds[0], logEc50Bounds[1]);
    out[3] = clamp(out[3], -3.0, 2.6); // hill in [0.05, 13.5]
    if (is5pl) out[4] = clamp(out[4], -2.2, 2.2); // asymmetry in [0.11, 9.0]
    return out;
  };

  let theta = boundTheta(initTheta);

  const residuals = (t: number[]): number[] => {
    const p = unpackParams(t, is5pl);
    const res = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      res[i] = sqrtWeights[i] * (points[i].y - evalCurve(model, p, points[i].x));
    }
    return res;
  };

  const costOf = (res: number[]): number => {
    let s = 0;
    for (let i = 0; i < res.length; i++) s += res[i] * res[i];
    return s;
  };

  let r = residuals(theta);
  let cost = costOf(r);
  let lambda = 1e-2;
  let converged = false;
  let iter = 0;

  for (iter = 1; iter <= maxIter; iter++) {
    // Central finite-difference Jacobian J[n][k] of residual r = sqrt(w)*(y - f)
    // We minimize sum(r^2), so J_f = -J_r, and step solves (J^T J + lambda diag) delta = -J^T r
    const J: number[][] = Array.from({ length: n }, () => new Array<number>(k).fill(0));
    for (let j = 0; j < k; j++) {
      const h = Math.max(1e-6, Math.abs(theta[j]) * 1e-5);
      const tPlus = [...theta];
      const tMinus = [...theta];
      tPlus[j] += h;
      tMinus[j] -= h;
      const rPlus = residuals(tPlus);
      const rMinus = residuals(tMinus);
      for (let i = 0; i < n; i++) {
        J[i][j] = (rPlus[i] - rMinus[i]) / (2 * h);
      }
    }

    // Build JtJ and Jtr
    const JtJ: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    const g = new Array<number>(k).fill(0);
    for (let a = 0; a < k; a++) {
      for (let i = 0; i < n; i++) g[a] += J[i][a] * r[i];
      for (let b = a; b < k; b++) {
        let s = 0;
        for (let i = 0; i < n; i++) s += J[i][a] * J[i][b];
        JtJ[a][b] = s;
        JtJ[b][a] = s;
      }
    }

    let accepted = false;
    for (let tries = 0; tries < 10; tries++) {
      const damped = JtJ.map((row, idx) =>
        row.map((val, jdx) => (idx === jdx ? val + lambda * Math.max(val, 1e-6) : val)),
      );
      const negG = g.map((v) => -v);
      const step = solveLinearSystem(damped, negG);
      if (!step || step.some((v) => !Number.isFinite(v))) {
        lambda *= 10;
        continue;
      }

      const cand = boundTheta(theta.map((v, idx) => v + step[idx]));
      const rCand = residuals(cand);
      const costCand = costOf(rCand);

      if (Number.isFinite(costCand) && costCand < cost) {
        const relImprove = (cost - costCand) / Math.max(cost, 1e-12);
        const stepNorm = Math.sqrt(step.reduce((acc, v) => acc + v * v, 0));
        theta = cand;
        r = rCand;
        cost = costCand;
        lambda = Math.max(lambda * 0.3, 1e-7);
        accepted = true;
        if (relImprove < 1e-10 || stepNorm < 1e-8) {
          converged = true;
        }
        break;
      } else {
        lambda = Math.min(lambda * 5, 1e9);
      }
    }

    if (converged || (!accepted && lambda >= 1e8)) {
      if (!converged && cost < 1e-6) converged = true;
      break;
    }
  }

  return { theta, cost, converged, iterations: iter };
}

export function fitDoseResponse(
  rawPoints: FitPoint[],
  model: CurveModel,
  weighting: WeightingMode = "1/y2",
): FitResult {
  const points = rawPoints.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0);

  if (model === "linear") {
    return fitLinear(points, weighting, "linear", false, null);
  }

  const distinctPositiveX = new Set(points.filter((p) => p.x > 0).map((p) => p.x));
  const minLevels = model === "5pl" ? 5 : 4;
  if (distinctPositiveX.size < minLevels || points.length < minLevels) {
    return fitLinear(
      points,
      weighting,
      model,
      true,
      `Need at least ${minLevels} nonzero standard concentrations for ${model.toUpperCase()} (found ${distinctPositiveX.size}); fell back to linear fit.`,
    );
  }

  const sortedByX = [...points].sort((a, b) => a.x - b.x);
  const posX = sortedByX.filter((p) => p.x > 0).map((p) => p.x);
  const minPosX = Math.min(...posX);
  const maxPosX = Math.max(...posX);

  const lowGroup = sortedByX.slice(0, Math.max(1, Math.floor(sortedByX.length * 0.25)));
  const highGroup = sortedByX.slice(Math.floor(sortedByX.length * 0.75));
  const yLow = lowGroup.reduce((s, p) => s + p.y, 0) / lowGroup.length;
  const yHigh = highGroup.reduce((s, p) => s + p.y, 0) / highGroup.length;
  const yMin = Math.min(...points.map((p) => p.y));
  const yMax = Math.max(...points.map((p) => p.y));
  const ySpan = Math.max(yMax - yMin, 1e-6);

  const ascending = yHigh >= yLow;
  const initBottom = ascending ? yMin - 0.02 * ySpan : yMax + 0.02 * ySpan;
  const initTop = ascending ? yMax + 0.05 * ySpan : yMin - 0.05 * ySpan;

  const logMinX = Math.log(minPosX);
  const logMaxX = Math.log(maxPosX);
  const logMid = 0.5 * (logMinX + logMaxX);
  const logEc50Bounds: [number, number] = [logMinX - 4.0, logMaxX + 4.0];

  const posAbsY = points.map((p) => Math.abs(p.y)).filter((v) => v > 1e-5);
  const yFloor = posAbsY.length > 0 ? Math.min(...posAbsY) * 0.25 : 0.01;

  // Estimate initial EC50 where signal crosses midpoint
  const yMidTarget = 0.5 * (yLow + yHigh);
  let bestMidLogX = logMid;
  let bestMidDist = Infinity;
  for (const p of points) {
    if (p.x <= 0) continue;
    const d = Math.abs(p.y - yMidTarget);
    if (d < bestMidDist) {
      bestMidDist = d;
      bestMidLogX = Math.log(p.x);
    }
  }

  const is5pl = model === "5pl";
  const starts: number[][] = [];
  const ec50Seeds = [bestMidLogX, logMid, logMinX + 0.25 * (logMaxX - logMinX), logMinX + 0.75 * (logMaxX - logMinX)];
  const hillSeeds = [Math.log(1.0), Math.log(1.8), Math.log(0.6)];

  for (const lEc of ec50Seeds) {
    for (const lH of hillSeeds) {
      if (is5pl) {
        starts.push([initBottom, initTop, lEc, lH, 0.0]);
        starts.push([initBottom, initTop, lEc, lH, Math.log(0.5)]);
        starts.push([initBottom, initTop, lEc, lH, Math.log(2.0)]);
      } else {
        starts.push([initBottom, initTop, lEc, lH]);
      }
    }
  }

  // If 5PL, also warm-start from the best 4PL solution
  if (is5pl) {
    const warm4 = fitDoseResponse(points, "4pl", weighting);
    if (warm4.fittedModel === "4pl" && warm4.converged) {
      const p4 = warm4.params;
      starts.unshift([
        p4.bottom,
        p4.top,
        Math.log(Math.max(p4.ec50, 1e-12)),
        Math.log(Math.max(p4.hill, 0.05)),
        0.0,
      ]);
      starts.unshift([
        p4.bottom,
        p4.top,
        Math.log(Math.max(p4.ec50, 1e-12)),
        Math.log(Math.max(p4.hill, 0.05)),
        Math.log(0.6),
      ]);
      starts.unshift([
        p4.bottom,
        p4.top,
        Math.log(Math.max(p4.ec50, 1e-12)),
        Math.log(Math.max(p4.hill, 0.05)),
        Math.log(1.6),
      ]);
    }
  }

  let best = runLevenbergMarquardt(points, starts[0], is5pl, weighting, yFloor, logEc50Bounds);
  for (let i = 1; i < starts.length; i++) {
    const res = runLevenbergMarquardt(points, starts[i], is5pl, weighting, yFloor, logEc50Bounds);
    if (res.cost < best.cost) {
      best = res;
    }
  }

  const params = unpackParams(best.theta, is5pl);
  const kParams = is5pl ? 5 : 4;
  const stats = computeStats(points, model, params, weighting, yFloor, kParams);

  // Sanity guard: if nonlinear fit exploded or produced flat/worse R^2 than linear fallback
  const degenerate =
    !Number.isFinite(stats.rSquared) ||
    Math.abs(params.top - params.bottom) < ySpan * 0.1 ||
    stats.rSquared < 0.5;

  if (degenerate) {
    const lin = fitLinear(
      points,
      weighting,
      model,
      true,
      `${model.toUpperCase()} fit was poorly constrained (R^2=${stats.rSquared.toFixed(3)}); switched to linear fallback.`,
    );
    if (lin.rSquared >= stats.rSquared) {
      return lin;
    }
  }

  return {
    requestedModel: model,
    fittedModel: model,
    usedFallback: false,
    fallbackReason: null,
    converged: best.converged || stats.rSquared > 0.95,
    iterations: best.iterations,
    direction: params.top >= params.bottom ? "ascending" : "descending",
    params,
    trueEc50: computeTrueEc50(model, params),
    rSquared: stats.rSquared,
    weightedSsr: stats.ssrWeighted,
    rmse: stats.rmse,
    aicc: stats.aicc,
    nPoints: points.length,
    weighting,
  };
}
