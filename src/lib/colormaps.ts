export type ColormapId = "blue" | "cividis" | "batlow";

interface ColormapSpec {
  id: ColormapId;
  label: string;
  citation: string;
  stops: [number, number, number][];
}

// Scientifically derived, luminance-monotonic, color-vision-deficiency safe colormaps
export const COLORMAPS: Record<ColormapId, ColormapSpec> = {
  blue: {
    id: "blue",
    label: "Mono Blue",
    citation: "Monotonic lightness sequential blue (low-glare light bench default)",
    stops: [
      [242, 247, 251], // #F2F7FB
      [198, 219, 239], // #C6DBEF
      [107, 174, 214], // #6BAED6
      [33, 113, 181],  // #2171B5
      [8, 48, 107],    // #08306B
    ],
  },
  cividis: {
    id: "cividis",
    label: "Cividis (CVD)",
    citation: "Nunez et al. (PLOS ONE 2018) CVD-invariant blue-to-yellow",
    stops: [
      [0, 34, 78],     // #00224E
      [51, 68, 108],   // #33446C
      [107, 109, 114], // #6B6D72
      [144, 139, 120], // #908B78
      [193, 180, 84],  // #C1B454
      [255, 233, 69],  // #FFE945
    ],
  },
  batlow: {
    id: "batlow",
    label: "Batlow (Crameri)",
    citation: "Crameri et al. (Nature Communications 2020) perceptually uniform",
    stops: [
      [1, 25, 89],     // #011959
      [23, 83, 98],    // #175362
      [108, 124, 60],  // #6C7C3C
      [201, 146, 60],  // #C9923C
      [251, 167, 141], // #FBA78D
      [250, 204, 250], // #FACCFA
    ],
  },
};

function relativeLuminance(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function sampleColormap(id: ColormapId, t: number): { bg: string; fg: string; border: string } {
  const stops = COLORMAPS[id].stops;
  const c = Math.max(0, Math.min(1, t));
  const scaled = c * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const r = Math.round(stops[idx][0] + frac * (stops[idx + 1][0] - stops[idx][0]));
  const g = Math.round(stops[idx][1] + frac * (stops[idx + 1][1] - stops[idx][1]));
  const b = Math.round(stops[idx][2] + frac * (stops[idx + 1][2] - stops[idx][2]));

  const lum = relativeLuminance(r, g, b);
  const fg = lum < 0.26 ? "#FFFFFF" : "#0F1722";
  const border =
    lum < 0.26
      ? `rgb(${Math.max(0, r - 18)},${Math.max(0, g - 18)},${Math.max(0, b - 18)})`
      : `rgb(${Math.max(0, r - 48)},${Math.max(0, g - 45)},${Math.max(0, b - 42)})`;
  return { bg: `rgb(${r},${g},${b})`, fg, border };
}

export function colormapGradientCss(id: ColormapId): string {
  const stops = COLORMAPS[id].stops;
  const parts = stops.map((rgb, i) => {
    const pct = Math.round((i / (stops.length - 1)) * 100);
    return `rgb(${rgb[0]},${rgb[1]},${rgb[2]}) ${pct}%`;
  });
  return `linear-gradient(90deg, ${parts.join(", ")})`;
}
