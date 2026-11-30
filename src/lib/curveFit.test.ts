import { describe, expect, it } from "vitest";
import { computeTrueEc50, evalCurve, fitDoseResponse, invertCurve } from "./curveFit";
import type { CurveParams } from "./types";

describe("curveFit numerical engine", () => {
  it("recovers ascending 4PL parameters accurately", () => {
    const truth: CurveParams = {
      bottom: 0.06,
      top: 2.85,
      ec50: 120,
      hill: 1.25,
      asymmetry: 1,
    };
    const xs = [0, 3.9, 7.8, 15.6, 31.25, 62.5, 125, 250, 500, 1000];
    const pts = xs.map((x) => ({ x, y: evalCurve("4pl", truth, x) }));

    const fit = fitDoseResponse(pts, "4pl", "none");
    expect(fit.fittedModel).toBe("4pl");
    expect(fit.usedFallback).toBe(false);
    expect(fit.direction).toBe("ascending");
    expect(fit.rSquared).toBeGreaterThan(0.9999);
    expect(fit.params.bottom).toBeCloseTo(truth.bottom, 3);
    expect(fit.params.top).toBeCloseTo(truth.top, 2);
    expect(Math.abs(fit.params.ec50 - truth.ec50) / truth.ec50).toBeLessThan(0.01);
    expect(Math.abs(fit.params.hill - truth.hill) / truth.hill).toBeLessThan(0.01);
  });

  it("recovers descending competitive ELISA 4PL curve", () => {
    const truth: CurveParams = {
      bottom: 2.4,
      top: 0.12,
      ec50: 45,
      hill: 1.1,
      asymmetry: 1,
    };
    const xs = [0, 2, 6, 18, 54, 162, 486, 1458];
    const pts = xs.map((x) => ({ x, y: evalCurve("4pl", truth, x) }));

    const fit = fitDoseResponse(pts, "4pl", "none");
    expect(fit.fittedModel).toBe("4pl");
    expect(fit.direction).toBe("descending");
    expect(fit.rSquared).toBeGreaterThan(0.9999);
    expect(Math.abs(fit.params.ec50 - truth.ec50) / truth.ec50).toBeLessThan(0.02);

    const inv = invertCurve("4pl", fit.params, evalCurve("4pl", truth, 45));
    expect(inv).not.toBeNull();
    expect(Math.abs((inv as number) - 45) / 45).toBeLessThan(0.02);
  });

  it("recovers asymmetric 5PL curve and beats 4PL on RMSE and AICc", () => {
    const truth: CurveParams = {
      bottom: 120,
      top: 48000,
      ec50: 85,
      hill: 1.5,
      asymmetry: 2.8,
    };
    const xs = [0, 1.5, 4, 10, 25, 60, 140, 350, 900, 2400];
    const pts = xs.flatMap((x) => {
      const y = evalCurve("5pl", truth, x);
      return [
        { x, y: y * 0.995 },
        { x, y: y * 1.005 },
      ];
    });

    const fit4 = fitDoseResponse(pts, "4pl", "1/y2");
    const fit5 = fitDoseResponse(pts, "5pl", "1/y2");
    expect(fit5.fittedModel).toBe("5pl");
    expect(fit5.rmse).toBeLessThan(fit4.rmse);
    expect(fit5.aicc).toBeLessThan(fit4.aicc);

    const trueEc50 = computeTrueEc50("5pl", truth)!;
    expect(fit5.trueEc50).not.toBeNull();
    expect(Math.abs((fit5.trueEc50 as number) - trueEc50) / trueEc50).toBeLessThan(0.03);
  });

  it("improves low-concentration recovery under 1/y2 weighting with proportional noise", () => {
    const truth: CurveParams = {
      bottom: 0.04,
      top: 3.1,
      ec50: 150,
      hill: 1.15,
      asymmetry: 1,
    };
    const xs = [0, 3.125, 6.25, 12.5, 25, 50, 100, 200, 400, 800];
    // Add realistic proportional noise at high signal (4% CV) so unweighted gets pulled by high standards
    const noise = [0.002, -0.001, 0.002, -0.003, 0.004, -0.008, 0.03, -0.05, 0.11, -0.12];
    const pts = xs.map((x, i) => ({ x, y: evalCurve("4pl", truth, x) + noise[i] }));

    const fitUnweighted = fitDoseResponse(pts, "4pl", "none");
    const fitWeighted = fitDoseResponse(pts, "4pl", "1/y2");

    const lowY = evalCurve("4pl", truth, 6.25);
    const errUnweighted = Math.abs((invertCurve("4pl", fitUnweighted.params, lowY) ?? 999) - 6.25) / 6.25;
    const errWeighted = Math.abs((invertCurve("4pl", fitWeighted.params, lowY) ?? 999) - 6.25) / 6.25;

    expect(errWeighted).toBeLessThan(errUnweighted);
    expect(errWeighted).toBeLessThan(0.15);
  });

  it("inverts 4PL and 5PL exactly inside asymptotes and returns null outside", () => {
    const p5: CurveParams = { bottom: 0.1, top: 3.0, ec50: 80, hill: 1.3, asymmetry: 0.65 };
    for (const x of [2, 15, 80, 300, 1200]) {
      const y = evalCurve("5pl", p5, x);
      const back = invertCurve("5pl", p5, y);
      expect(back).not.toBeNull();
      expect(Math.abs((back as number) - x) / x).toBeLessThan(1e-7);
    }
    expect(invertCurve("5pl", p5, 0.05)).toBeNull();
    expect(invertCurve("5pl", p5, 3.2)).toBeNull();
  });

  it("falls back cleanly to linear regression when fewer than 4 nonzero levels exist", () => {
    const pts = [
      { x: 0, y: 0.05 },
      { x: 10, y: 0.45 },
      { x: 50, y: 2.05 },
    ];
    const fit = fitDoseResponse(pts, "4pl", "none");
    expect(fit.usedFallback).toBe(true);
    expect(fit.fittedModel).toBe("linear");
    expect(fit.fallbackReason).toContain("linear");
    expect(fit.params.slope).toBeCloseTo(0.04, 3);
    expect(fit.params.intercept).toBeCloseTo(0.05, 3);
  });
});
