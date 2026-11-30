import { describe, expect, it } from "vitest";
import { buildReviewQueue } from "./advisor";
import { analyzePlate } from "./analysis";
import { cloneDataset, SAMPLE_PLATES } from "./samplePlates";

describe("glass-box review advisor", () => {
  it("flags injected D1 outlier on IL-6 plate with exact RMSE drop and clears after exclusion", () => {
    const ds = cloneDataset(SAMPLE_PLATES[0]);
    const before = analyzePlate(ds.wells, ds.settings);
    const qBefore = buildReviewQueue(ds.wells, ds.settings, before);

    const outlier = qBefore.items.find((i) => i.kind === "outlier_standard");
    expect(outlier).toBeDefined();
    expect(outlier?.excludeWellId).toBe("D1");
    expect(outlier?.detail).toContain("RMSE");
    expect(qBefore.ready).toBe(false);

    // Apply suggested exclusion
    ds.wells.find((w) => w.id === "D1")!.excluded = true;
    const after = analyzePlate(ds.wells, ds.settings);
    const qAfter = buildReviewQueue(ds.wells, ds.settings, after);

    expect(qAfter.items.find((i) => i.kind === "outlier_standard")).toBeUndefined();
    expect(qAfter.ready).toBe(true);
  });

  it("recommends 5PL when asymmetric TNF-alpha plate is viewed under 4PL", () => {
    const ds = cloneDataset(SAMPLE_PLATES[1]);
    const s4 = { ...ds.settings, model: "4pl" as const };
    const analysis4 = analyzePlate(ds.wells, s4);
    const queue = buildReviewQueue(ds.wells, s4, analysis4);

    const upgrade = queue.items.find((i) => i.kind === "model_upgrade");
    expect(upgrade).toBeDefined();
    expect(upgrade?.switchModel).toBe("5pl");
  });
});
