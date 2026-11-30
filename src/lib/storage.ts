import type { ColormapId } from "./colormaps";
import type { PlateDataset, WellData } from "./types";

const SESSION_KEY = "wellbench:v1:session";
const TEMPLATE_KEY = "wellbench:v1:layout_template";
const CMAP_KEY = "wellbench:v1:colormap";

export interface SavedPlateTemplate {
  name: string;
  savedAt: string;
  wells: Pick<WellData, "id" | "role" | "sampleId" | "concentration" | "dilution">[];
}

export function loadSavedSession(): PlateDataset | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PlateDataset;
    if (!parsed || !Array.isArray(parsed.wells) || parsed.wells.length !== 96 || !parsed.settings) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(dataset: PlateDataset): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(dataset));
  } catch {
    // Ignore storage quota errors in restricted private browsing modes
  }
}

export function clearSavedSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // noop
  }
}

export function loadSavedColormap(): ColormapId {
  try {
    const v = localStorage.getItem(CMAP_KEY);
    if (v === "blue" || v === "cividis" || v === "batlow") return v;
  } catch {
    // noop
  }
  return "blue";
}

export function saveColormap(id: ColormapId): void {
  try {
    localStorage.setItem(CMAP_KEY, id);
  } catch {
    // noop
  }
}

export function saveLayoutTemplate(dataset: PlateDataset): SavedPlateTemplate {
  const tpl: SavedPlateTemplate = {
    name: dataset.name,
    savedAt: new Date().toLocaleTimeString(),
    wells: dataset.wells.map((w) => ({
      id: w.id,
      role: w.role,
      sampleId: w.sampleId,
      concentration: w.concentration,
      dilution: w.dilution,
    })),
  };
  try {
    localStorage.setItem(TEMPLATE_KEY, JSON.stringify(tpl));
  } catch {
    // noop
  }
  return tpl;
}

export function loadLayoutTemplate(): SavedPlateTemplate | null {
  try {
    const raw = localStorage.getItem(TEMPLATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedPlateTemplate;
    if (!parsed || !Array.isArray(parsed.wells) || parsed.wells.length !== 96) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function applyLayoutTemplate(wells: WellData[], tpl: SavedPlateTemplate): WellData[] {
  const byId = new Map(tpl.wells.map((t) => [t.id, t]));
  return wells.map((w) => {
    const t = byId.get(w.id);
    if (!t) return w;
    return {
      ...w,
      role: w.signal === null && t.role !== "empty" ? "empty" : t.role,
      sampleId: t.sampleId,
      concentration: t.concentration,
      dilution: t.dilution,
      excluded: false,
    };
  });
}
