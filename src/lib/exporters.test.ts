import { describe, expect, it } from "vitest";
import { analyzePlate } from "./analysis";
import { buildRawPlateCsv, buildResultsCsv, buildResultsTsv } from "./exporters";
import { parsePlateText } from "./parser";
import { cloneDataset, SAMPLE_PLATES } from "./samplePlates";

describe("local assay exporters", () => {
  it("generates complete QC CSV with curve metadata, samples, and standards recovery", () => {
    const ds = cloneDataset(SAMPLE_PLATES[0]);
    const analysis = analyzePlate(ds.wells, ds.settings);
    const csv = buildResultsCsv(ds, analysis);

    expect(csv).toContain("# Model,4PL");
    expect(csv).toContain("# Weighting,1/y2");
    expect(csv).toContain("## SAMPLES_AND_QC");
    expect(csv).toContain("## STANDARDS_RECOVERY");
    expect(csv).toContain("Serum-05");
    expect(csv).toContain("BELOW_LLOQ");
    expect(csv).toContain("ABOVE_ULOQ");
  });

  it("round-trips raw 8x12 plate CSV through parser cleanly", () => {
    const ds = cloneDataset(SAMPLE_PLATES[0]);
    const rawCsv = buildRawPlateCsv(ds);
    const reparsed = parsePlateText(rawCsv);

    expect(reparsed.populatedCount).toBeGreaterThan(60);
    expect(reparsed.wells.find((w) => w.id === "A1")?.signal).toBeCloseTo(
      ds.wells.find((w) => w.id === "A1")!.signal!,
      4,
    );
  });

  it("exports clean tab-separated table for direct Excel and Benchling paste", () => {
    const ds = cloneDataset(SAMPLE_PLATES[0]);
    const analysis = analyzePlate(ds.wells, ds.settings);
    const tsv = buildResultsTsv(ds, analysis);
    const lines = tsv.split("\n");
    expect(lines[0]).toContain("SampleID\tRole\tWells");
    expect(lines.length).toBe(analysis.samples.length + 1);
  });
});
