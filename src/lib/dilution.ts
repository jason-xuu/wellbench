import type { WellData } from "./types";

export type DilutionDirection = "down" | "across";

export interface SerialDilutionOptions {
  topConc: number;
  factor: number; // e.g., 2, 3, 4, 5, 10
  direction: DilutionDirection;
  lastIsBlank: boolean;
}

export interface SerialDilutionPlan {
  patches: Record<string, Partial<WellData>>;
  levels: number;
  replicatesPerLevel: number;
  previewLabels: string[];
}

function cleanConc(v: number): number {
  if (v === 0) return 0;
  return Number(v.toPrecision(4));
}

export function inferDilutionDirection(selectedWells: WellData[]): DilutionDirection {
  if (selectedWells.length === 0) return "down";
  const rows = new Set(selectedWells.map((w) => w.row));
  const cols = new Set(selectedWells.map((w) => w.col));
  return cols.size > rows.size ? "across" : "down";
}

export function buildSerialDilutionPlan(
  selectedWells: WellData[],
  options: SerialDilutionOptions,
): SerialDilutionPlan {
  const { topConc, factor, direction, lastIsBlank } = options;
  if (selectedWells.length === 0 || !Number.isFinite(topConc) || topConc <= 0 || !Number.isFinite(factor) || factor <= 1) {
    return { patches: {}, levels: 0, replicatesPerLevel: 0, previewLabels: [] };
  }

  // Group wells by primary axis (row index for "down", col index for "across")
  const axisGroups = new Map<number, WellData[]>();
  for (const w of selectedWells) {
    const key = direction === "down" ? w.row : w.col;
    const arr = axisGroups.get(key) ?? [];
    arr.push(w);
    axisGroups.set(key, arr);
  }

  const orderedKeys = Array.from(axisGroups.keys()).sort((a, b) => a - b);
  const patches: Record<string, Partial<WellData>> = {};
  const previewLabels: string[] = [];

  orderedKeys.forEach((axisKey, idx) => {
    const group = axisGroups.get(axisKey)!;
    const isBlankRow = lastIsBlank && orderedKeys.length >= 2 && idx === orderedKeys.length - 1;

    if (isBlankRow) {
      previewLabels.push("Blank (0)");
      for (const w of group) {
        patches[w.id] = {
          role: "blank",
          sampleId: "Blank",
          concentration: 0,
          dilution: 1,
          excluded: false,
        };
      }
    } else {
      const conc = cleanConc(topConc / Math.pow(factor, idx));
      previewLabels.push(String(conc));
      for (const w of group) {
        patches[w.id] = {
          role: "standard",
          sampleId: `STD-${idx + 1}`,
          concentration: conc,
          dilution: 1,
          excluded: false,
        };
      }
    }
  });

  const repCounts = orderedKeys.map((k) => axisGroups.get(k)!.length);
  const replicatesPerLevel = Math.max(...repCounts, 0);

  return {
    patches,
    levels: orderedKeys.length,
    replicatesPerLevel,
    previewLabels,
  };
}
