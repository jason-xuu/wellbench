import { describe, expect, it } from "vitest";
import { analyzePlate } from "./analysis";
import { cloneDataset, SAMPLE_PLATES } from "./samplePlates";

describe("plate QC analysis engine", () => {
  it("analyzes IL-6 4PL sample plate, catches outlier standard and QC flags, and improves on exclusion", () => {
    const ds = cloneDataset(SAMPLE_PLATES[0]);
    const before = analyzePlate(ds.wells, ds.settings);

    expect(before.fit.fittedModel).toBe("4pl");
    expect(before.fit.rSquared).toBeGreaterThan(0.95);
    expect(before.limits.blankCount).toBe(4);
    expect(before.limits.lodConc).not.toBeNull();
    expect(before.limits.lloq).not.toBeNull();
    expect(before.limits.uloq).not.toBeNull();

    // Built-in anomalies: Serum-05 < LLOQ, Serum-08 > ULOQ, Serum-06 high %CV
    const s5 = before.samples.find((s) => s.sampleId === "Serum-05")!;
    const s6 = before.samples.find((s) => s.sampleId === "Serum-06")!;
    const s8 = before.samples.find((s) => s.sampleId === "Serum-08")!;
    expect(s5.rangeStatus).toBe("BELOW_LLOQ");
    expect(s8.rangeStatus).toBe("ABOVE_ULOQ");
    expect(s6.cvPct ?? 0).toBeGreaterThan(15);
    expect(s6.qcStatus).toBe("WARN");

    // Exclude injected pipetting outlier D1 in STD-4 and verify RMSE drops
    const d1 = ds.wells.find((w) => w.id === "D1")!;
    d1.excluded = true;
    const after = analyzePlate(ds.wells, ds.settings);
    expect(after.fit.rmse).toBeLessThan(before.fit.rmse);
    expect(after.summary.excludedWells).toBe(1);
    expect(after.wellFlags["D1"]).toBe("EXCLUDED");
  });

  it("shows 5PL beating 4PL on asymmetric TNF-alpha sample plate", () => {
    const ds = cloneDataset(SAMPLE_PLATES[1]);
    const res = analyzePlate(ds.wells, ds.settings);

    expect(res.fit.fittedModel).toBe("5pl");
    expect(res.comparisons["5pl"].rmse).toBeLessThan(res.comparisons["4pl"].rmse);
    expect(res.comparisons["5pl"].aicc).toBeLessThan(res.comparisons["4pl"].aicc);
  });

  it("handles descending competitive ELISA plate and computes valid LOD", () => {
    const ds = cloneDataset(SAMPLE_PLATES[2]);
    const res = analyzePlate(ds.wells, ds.settings);

    expect(res.fit.direction).toBe("descending");
    expect(res.fit.rSquared).toBeGreaterThan(0.99);
    expect(res.limits.lodConc).not.toBeNull();
    expect((res.limits.lodConc as number) > 0).toBe(true);
    const c1 = res.samples.find((s) => s.sampleId === "Cort-01")!;
    expect(c1.finalConc).not.toBeNull();
    expect(Math.abs((c1.finalConc as number) - 18) / 18).toBeLessThan(0.15);
  });

  it("applies blank subtraction cleanly without breaking EC50 recovery", () => {
    const ds = cloneDataset(SAMPLE_PLATES[0]);
    ds.wells.find((w) => w.id === "D1")!.excluded = true;
    const noSub = analyzePlate(ds.wells, { ...ds.settings, subtractBlank: false });
    const withSub = analyzePlate(ds.wells, { ...ds.settings, subtractBlank: true });

    expect(withSub.limits.blankMean).toBeCloseTo(0, 6);
    expect(withSub.fit.params.bottom).toBeLessThan(noSub.fit.params.bottom);
    expect(Math.abs(withSub.fit.params.ec50 - noSub.fit.params.ec50) / noSub.fit.params.ec50).toBeLessThan(0.1);
  });
});
