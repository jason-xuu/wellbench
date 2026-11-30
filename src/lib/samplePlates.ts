import { evalCurve } from "./curveFit";
import { createEmptyPlate } from "./parser";
import type { CurveParams, PlateDataset, WellData } from "./types";

function seededNoise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    const u1 = Math.max(s / 4294967296, 1e-7);
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    const u2 = s / 4294967296;
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function buildIl6ElisaPlate(): PlateDataset {
  const wells = createEmptyPlate();
  const rand = seededNoise(20261129);
  const truth: CurveParams = {
    bottom: 0.058,
    top: 2.94,
    ec50: 118,
    hill: 1.18,
    asymmetry: 1,
  };

  // Cols 1-2: 7-point 2x serial dilution (1000 -> 15.625 pg/mL) + Blank in H1-H2
  const stdConcs = [1000, 500, 250, 125, 62.5, 31.25, 15.625];
  for (let r = 0; r < 7; r++) {
    const conc = stdConcs[r];
    const base = evalCurve("4pl", truth, conc);
    for (let c = 0; c < 2; c++) {
      const w = wells[r * 12 + c];
      w.role = "standard";
      w.sampleId = `STD-${r + 1}`;
      w.concentration = conc;
      // Inject one realistic pipetting outlier at D1 (row 3, col 0) so user sees CV flag and can exclude it
      const extra = r === 3 && c === 0 ? 0.38 : 0;
      w.signal = round4(Math.max(0.02, base * (1 + 0.022 * rand()) + extra));
    }
  }
  // Blanks H1, H2 + extra blanks H3, H4 for solid blank SD
  const blankCoords: [number, number][] = [
    [7, 0],
    [7, 1],
    [7, 2],
    [7, 3],
  ];
  for (const [r, c] of blankCoords) {
    const w = wells[r * 12 + c];
    w.role = "blank";
    w.sampleId = "Blank";
    w.concentration = 0;
    w.signal = round4(Math.max(0.035, 0.058 + 0.0045 * rand()));
  }

  // QC Controls in cols 3-4 rows A-C (High 400, Mid 100, Low 25 pg/mL)
  const qcs = [
    { row: 0, id: "QC-High", conc: 400, drift: 1.02 },
    { row: 1, id: "QC-Mid", conc: 100, drift: 0.98 },
    { row: 2, id: "QC-Low", conc: 25, drift: 1.04 },
  ];
  for (const qc of qcs) {
    const base = evalCurve("4pl", truth, qc.conc * qc.drift);
    for (let c = 2; c < 4; c++) {
      const w = wells[qc.row * 12 + c];
      w.role = "qc";
      w.sampleId = qc.id;
      w.concentration = qc.conc;
      w.dilution = 1;
      w.signal = round4(base * (1 + 0.025 * rand()));
    }
  }

  // Unknown serum samples in pairs across remaining wells
  interface UnkSpec {
    id: string;
    trueConc: number; // pre-dilution concentration in well
    dilution: number;
    spikeSecond?: number;
  }
  const unknowns: UnkSpec[] = [
    { id: "Serum-01", trueConc: 84, dilution: 2 },
    { id: "Serum-02", trueConc: 215, dilution: 2 },
    { id: "Serum-03", trueConc: 42, dilution: 1 },
    { id: "Serum-04", trueConc: 310, dilution: 4 },
    { id: "Serum-05", trueConc: 6.2, dilution: 1 }, // < LLOQ
    { id: "Serum-06", trueConc: 145, dilution: 2, spikeSecond: 0.48 }, // High %CV fault
    { id: "Serum-07", trueConc: 58, dilution: 1 },
    { id: "Serum-08", trueConc: 1650, dilution: 2 }, // > ULOQ
    { id: "Serum-09", trueConc: 96, dilution: 2 },
    { id: "Serum-10", trueConc: 178, dilution: 2 },
    { id: "Serum-11", trueConc: 28, dilution: 1 },
    { id: "Serum-12", trueConc: 410, dilution: 4 },
    { id: "Serum-13", trueConc: 73, dilution: 2 },
    { id: "Serum-14", trueConc: 260, dilution: 2 },
    { id: "Serum-15", trueConc: 19, dilution: 1 },
    { id: "Serum-16", trueConc: 520, dilution: 4 },
    { id: "Serum-17", trueConc: 132, dilution: 2 },
    { id: "Serum-18", trueConc: 88, dilution: 2, spikeSecond: -0.35 }, // High %CV fault
    { id: "Serum-19", trueConc: 47, dilution: 1 },
    { id: "Serum-20", trueConc: 340, dilution: 4 },
    { id: "Serum-21", trueConc: 64, dilution: 1 },
    { id: "Serum-22", trueConc: 192, dilution: 2 },
    { id: "Serum-23", trueConc: 112, dilution: 2 },
    { id: "Serum-24", trueConc: 295, dilution: 4 },
  ];

  // Fill unknown pairs into available adjacent slots
  const slots: [number, number][] = [];
  for (let pairCol = 2; pairCol <= 10; pairCol += 2) {
    for (let r = 0; r < 8; r++) {
      const w1 = wells[r * 12 + pairCol];
      const w2 = wells[r * 12 + pairCol + 1];
      if (w1.role === "empty" && w2.role === "empty") {
        slots.push([r, pairCol]);
      }
    }
  }

  unknowns.forEach((u, idx) => {
    const slot = slots[idx];
    if (!slot) return;
    const [r, c] = slot;
    const base = evalCurve("4pl", truth, u.trueConc);
    for (let rep = 0; rep < 2; rep++) {
      const w = wells[r * 12 + c + rep];
      w.role = "unknown";
      w.sampleId = u.id;
      w.dilution = u.dilution;
      const noise = rep === 1 && u.spikeSecond ? u.spikeSecond : base * 0.028 * rand();
      w.signal = round4(Math.max(0.03, base + noise));
    }
  });

  return {
    id: "il6-elisa-4pl",
    name: "Human IL-6 Sandwich ELISA (4PL)",
    description:
      "Classic 450 nm absorbance plate with 7-point 2x standards, 3 QC controls, 24 diluted serum unknowns, plus realistic pipetting CV and range flags.",
    sourceLabel: "Built-in demo: IL6_Plate_042_OD450.csv",
    sourceHash: "demo-il6-4pl-v1",
    loadedAt: "Demo plate",
    settings: {
      model: "4pl",
      weighting: "1/y2",
      subtractBlank: false,
      cvThresholdPct: 15,
      recoveryMinPct: 80,
      recoveryMaxPct: 120,
      concUnit: "pg/mL",
      signalUnit: "OD450",
    },
    wells,
  };
}

function buildAsymmetric5plPlate(): PlateDataset {
  const wells = createEmptyPlate();
  const rand = seededNoise(99104);
  const truth: CurveParams = {
    bottom: 145,
    top: 52000,
    ec50: 95,
    hill: 1.55,
    asymmetry: 2.75,
  };

  const stdConcs = [2000, 667, 222, 74.1, 24.7, 8.23, 2.74];
  for (let r = 0; r < 7; r++) {
    const conc = stdConcs[r];
    const base = evalCurve("5pl", truth, conc);
    for (let c = 0; c < 2; c++) {
      const w = wells[r * 12 + c];
      w.role = "standard";
      w.sampleId = `CAL-${r + 1}`;
      w.concentration = conc;
      w.signal = Math.round(Math.max(50, base * (1 + 0.018 * rand())));
    }
  }

  for (let c = 0; c < 4; c++) {
    const w = wells[7 * 12 + c];
    w.role = "blank";
    w.sampleId = "Blank";
    w.concentration = 0;
    w.signal = Math.round(145 + 14 * rand());
  }

  const samples: { id: string; role: "qc" | "unknown"; conc: number; dilution: number }[] = [
    { id: "QC-High", role: "qc", conc: 500, dilution: 1 },
    { id: "QC-Low", role: "qc", conc: 15, dilution: 1 },
    { id: "Lysate-A1", role: "unknown", conc: 42, dilution: 2 },
    { id: "Lysate-A2", role: "unknown", conc: 185, dilution: 2 },
    { id: "Lysate-B1", role: "unknown", conc: 11.4, dilution: 1 },
    { id: "Lysate-B2", role: "unknown", conc: 620, dilution: 5 },
    { id: "Lysate-C1", role: "unknown", conc: 88, dilution: 2 },
    { id: "Lysate-C2", role: "unknown", conc: 290, dilution: 2 },
    { id: "Lysate-D1", role: "unknown", conc: 1.4, dilution: 1 },
    { id: "Lysate-D2", role: "unknown", conc: 3100, dilution: 10 },
  ];

  samples.forEach((s, idx) => {
    const r = idx % 7;
    const colBase = 2 + Math.floor(idx / 7) * 2;
    const base = evalCurve("5pl", truth, s.conc);
    for (let rep = 0; rep < 2; rep++) {
      const w = wells[r * 12 + colBase + rep];
      w.role = s.role;
      w.sampleId = s.id;
      w.concentration = s.role === "qc" ? s.conc : null;
      w.dilution = s.dilution;
      w.signal = Math.round(Math.max(40, base * (1 + 0.022 * rand())));
    }
  });

  return {
    id: "tnfa-5pl-rfu",
    name: "TNF-alpha Asymmetric Assay (5PL, RFU)",
    description:
      "Fluorescence assay with strong upper-asymptote skew where 5PL markedly improves residual RMSE and AICc over symmetric 4PL.",
    sourceLabel: "Built-in demo: TNFa_Asym_RFU.csv",
    sourceHash: "demo-tnfa-5pl-v1",
    loadedAt: "Demo plate",
    settings: {
      model: "5pl",
      weighting: "1/y2",
      subtractBlank: false,
      cvThresholdPct: 15,
      recoveryMinPct: 80,
      recoveryMaxPct: 120,
      concUnit: "ng/L",
      signalUnit: "RFU",
    },
    wells,
  };
}

function buildCompetitivePlate(): PlateDataset {
  const wells = createEmptyPlate();
  const rand = seededNoise(77421);
  const truth: CurveParams = {
    bottom: 2.32,
    top: 0.14,
    ec50: 38,
    hill: 1.08,
    asymmetry: 1,
  };

  const stdConcs = [1000, 333, 111, 37, 12.3, 4.1, 1.37];
  for (let r = 0; r < 7; r++) {
    const conc = stdConcs[r];
    const base = evalCurve("4pl", truth, conc);
    for (let c = 0; c < 2; c++) {
      const w = wells[r * 12 + c];
      w.role = "standard";
      w.sampleId = `STD-${r + 1}`;
      w.concentration = conc;
      w.signal = round4(Math.max(0.05, base * (1 + 0.02 * rand())));
    }
  }
  for (let c = 0; c < 4; c++) {
    const w = wells[7 * 12 + c];
    w.role = "blank";
    w.sampleId = "B0 (Zero)";
    w.concentration = 0;
    w.signal = round4(2.32 + 0.042 * rand());
  }

  const unknowns = [
    { id: "Cort-01", conc: 18, dil: 1 },
    { id: "Cort-02", conc: 62, dil: 2 },
    { id: "Cort-03", conc: 145, dil: 2 },
    { id: "Cort-04", conc: 8.5, dil: 1 },
    { id: "Cort-05", conc: 290, dil: 5 },
    { id: "Cort-06", conc: 41, dil: 1 },
  ];

  unknowns.forEach((u, idx) => {
    const base = evalCurve("4pl", truth, u.conc);
    for (let rep = 0; rep < 2; rep++) {
      const w = wells[idx * 12 + 2 + rep];
      w.role = "unknown";
      w.sampleId = u.id;
      w.dilution = u.dil;
      w.signal = round4(Math.max(0.05, base * (1 + 0.025 * rand())));
    }
  });

  return {
    id: "cortisol-competitive-4pl",
    name: "Cortisol Competitive ELISA (Descending 4PL)",
    description:
      "Inverse-signal competitive immunoassay where signal decreases with concentration; tests descending 4PL solver and inverted LOD logic.",
    sourceLabel: "Built-in demo: Cortisol_CompELISA.csv",
    sourceHash: "demo-cortisol-4pl-v1",
    loadedAt: "Demo plate",
    settings: {
      model: "4pl",
      weighting: "1/y2",
      subtractBlank: false,
      cvThresholdPct: 15,
      recoveryMinPct: 80,
      recoveryMaxPct: 120,
      concUnit: "ng/mL",
      signalUnit: "OD450",
    },
    wells,
  };
}

export const SAMPLE_PLATES: PlateDataset[] = [
  buildIl6ElisaPlate(),
  buildAsymmetric5plPlate(),
  buildCompetitivePlate(),
];

export function cloneDataset(ds: PlateDataset): PlateDataset {
  return {
    ...ds,
    settings: { ...ds.settings },
    wells: ds.wells.map((w: WellData) => ({ ...w })),
  };
}
