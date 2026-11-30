import { describe, expect, it } from "vitest";
import { parsePlateText } from "./parser";

describe("multi-format plate reader parser", () => {
  it("parses BioTek Gen5 style CSV with metadata preamble", () => {
    const gen5Csv = [
      "Software Version,3.11.19",
      "Experiment File Path,C:\\Assays\\IL6_Run.xpt",
      "Date,11/29/2026",
      "Reader Type:,Synergy H1",
      "Read 1:450",
      "",
      ",1,2,3,4,5,6,7,8,9,10,11,12",
      "A,2.71,2.68,1.92,1.95,0.88,0.86,0.44,0.45,1.21,1.19,0.65,0.67",
      "B,2.21,2.19,1.10,1.12,0.52,0.50,0.31,0.32,0.74,0.76,0.48,0.49",
      "C,1.58,1.61,0.45,0.44,0.29,0.30,0.22,0.21,0.55,0.53,0.39,0.40",
      "D,0.98,1.01,0.84,0.82,0.62,0.61,0.77,0.79,0.91,0.88,0.64,0.62",
      "E,0.56,0.54,1.33,1.35,0.42,0.41,0.59,0.58,0.47,0.46,0.33,0.34",
      "F,0.31,0.30,0.69,0.71,0.28,0.29,0.44,0.43,0.36,0.35,0.25,0.26",
      "G,0.17,0.18,0.51,0.50,0.19,0.20,0.28,0.27,0.24,0.25,0.18,0.19",
      "H,0.06,0.05,0.06,0.06,0.41,0.42,0.55,0.53,0.48,0.49,0.29,0.30",
    ].join("\n");

    const parsed = parsePlateText(gen5Csv);
    expect(parsed.populatedCount).toBe(96);
    expect(parsed.formatDetected).toContain("8x12");
    expect(parsed.wells.find((w) => w.id === "A1")?.signal).toBeCloseTo(2.71, 4);
    expect(parsed.wells.find((w) => w.id === "H12")?.signal).toBeCloseTo(0.30, 4);
    expect(parsed.wells.find((w) => w.id === "A1")?.role).toBe("standard");
    expect(parsed.wells.find((w) => w.id === "H1")?.role).toBe("blank");
  });

  it("parses tidy well-level CSV preserving roles, samples, concentrations, and dilutions", () => {
    const tidy = [
      "Well,OD450,Role,Sample,Concentration,Dilution",
      "A1,2.80,standard,STD-1,1000,1",
      "A2,2.76,standard,STD-1,1000,1",
      "H1,0.05,blank,Blank,0,1",
      "C3,1.12,unknown,Patient-A, ,4",
      "C4,1.15,unknown,Patient-A, ,4",
    ].join("\n");

    const parsed = parsePlateText(tidy);
    expect(parsed.populatedCount).toBe(5);
    expect(parsed.formatDetected).toContain("Tidy");
    const c3 = parsed.wells.find((w) => w.id === "C3")!;
    expect(c3.role).toBe("unknown");
    expect(c3.sampleId).toBe("Patient-A");
    expect(c3.dilution).toBe(4);
    expect(c3.signal).toBeCloseTo(1.12, 4);
  });

  it("parses tab-delimited headerless 8x12 numeric grid", () => {
    const rows = Array.from({ length: 8 }, (_, r) =>
      Array.from({ length: 12 }, (_, c) => (0.1 + r * 0.2 + c * 0.01).toFixed(3)).join("\t"),
    );
    const parsed = parsePlateText(rows.join("\n"));
    expect(parsed.populatedCount).toBe(96);
    expect(parsed.wells.find((w) => w.id === "B3")?.signal).toBeCloseTo(0.32, 3);
  });

  it("parses partial 8x6 Excel paste with optional 1..6 header and preserves blank well positions", () => {
    const partial = [
      "1\t2\t3\t4\t5\t6",
      "2.50\t2.48\t1.10\t\t0.82\t0.80",
      "1.95\t1.92\t0.75\t0.74\t0.61\t0.62",
      "1.30\t1.32\t0.51\t0.52\t0.44\t0.45",
      "0.78\t0.76\t0.33\t0.34\t0.29\t0.28",
      "0.42\t0.41\t0.21\t0.22\t0.19\t0.20",
      "0.22\t0.23\t0.15\t0.14\t0.12\t0.13",
      "0.12\t0.11\t0.09\t0.10\t0.08\t0.09",
      "0.05\t0.06\t0.06\t0.05\t0.07\t0.06",
    ].join("\n");

    const parsed = parsePlateText(partial);
    expect(parsed.populatedCount).toBe(47);
    expect(parsed.formatDetected).toContain("8x6");
    expect(parsed.wells.find((w) => w.id === "A1")?.signal).toBeCloseTo(2.5, 3);
    expect(parsed.wells.find((w) => w.id === "A4")?.signal).toBeNull();
    expect(parsed.wells.find((w) => w.id === "A5")?.signal).toBeCloseTo(0.82, 3);
    expect(parsed.wells.find((w) => w.id === "A7")?.signal).toBeNull();
  });

  it("throws clear error on non-plate garbage input", () => {
    expect(() => parsePlateText("hello,world\nfoo,bar")).toThrow(/Could not locate/);
  });
});
