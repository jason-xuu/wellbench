import type { WellData, WellRole } from "./types";

const ROWS = ["A", "B", "C", "D", "E", "F", "G", "H"];

export interface ParsedPlateImport {
  formatDetected: string;
  wells: WellData[];
  populatedCount: number;
  warnings: string[];
}

export function createEmptyPlate(): WellData[] {
  const wells: WellData[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 12; c++) {
      wells.push({
        id: `${ROWS[r]}${c + 1}`,
        row: r,
        col: c,
        signal: null,
        role: "empty",
        sampleId: "",
        concentration: null,
        dilution: 1,
        excluded: false,
      });
    }
  }
  return wells;
}

function splitDelimitedLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delim && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function detectDelimiter(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 30);
  const scores: Record<string, number> = { ",": 0, "\t": 0, ";": 0 };
  for (const line of lines) {
    scores[","] += (line.match(/,/g) ?? []).length;
    scores["\t"] += (line.match(/\t/g) ?? []).length;
    scores[";"] += (line.match(/;/g) ?? []).length;
  }
  if (scores["\t"] >= scores[","] && scores["\t"] >= scores[";"] && scores["\t"] > 0) return "\t";
  if (scores[";"] > scores[","]) return ";";
  return ",";
}

function parseNum(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^["']|["']$/g, "");
  if (!cleaned || cleaned === "-" || /^na$/i.test(cleaned) || /^ovrflw$/i.test(cleaned)) {
    return null;
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function normalizeRole(raw: string): WellRole | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s === "blank" || s === "blk" || s === "zero") return "blank";
  if (s === "standard" || s === "std" || s === "calibrator" || s === "cal") return "standard";
  if (s === "qc" || s === "control" || s === "ctrl") return "qc";
  if (s === "unknown" || s === "unk" || s === "sample" || s === "smp") return "unknown";
  if (s === "empty") return "empty";
  return null;
}

function parseWellId(raw: string): { row: number; col: number } | null {
  const m = raw.trim().toUpperCase().match(/^([A-H])0?([1-9]|1[0-2])$/);
  if (!m) return null;
  const row = ROWS.indexOf(m[1]);
  const col = Number(m[2]) - 1;
  return { row, col };
}

function applyDefaultLayout(wells: WellData[]): void {
  // Default pragmatic layout when importing raw signal-only plate matrix:
  // Cols 1-2 rows A-G = 7-point 2x serial standards (1000 down to 15.625), H1-H2 = Blank, rest = duplicate unknowns by row pair
  const defaultConcs = [1000, 500, 250, 125, 62.5, 31.25, 15.625];
  let unkIndex = 1;
  const pairSampleMap = new Map<string, string>();

  for (const w of wells) {
    if (w.signal === null) {
      w.role = "empty";
      continue;
    }
    if (w.col === 0 || w.col === 1) {
      if (w.row === 7) {
        w.role = "blank";
        w.sampleId = "Blank";
        w.concentration = 0;
      } else {
        w.role = "standard";
        w.sampleId = `STD-${w.row + 1}`;
        w.concentration = defaultConcs[w.row];
      }
    } else {
      // Group adjacent column pairs (3-4, 5-6, 7-8, 9-10, 11-12) as duplicate unknowns
      const pairCol = Math.floor((w.col - 2) / 2);
      const pairKey = `${pairCol}-${w.row}`;
      let sName = pairSampleMap.get(pairKey);
      if (!sName) {
        sName = `S${String(unkIndex++).padStart(2, "0")}`;
        pairSampleMap.set(pairKey, sName);
      }
      w.role = "unknown";
      w.sampleId = sName;
      w.dilution = 1;
    }
  }
}

export function parsePlateRows(grid: string[][]): ParsedPlateImport {
  const warnings: string[] = [];
  const wells = createEmptyPlate();

  // Strategy 1: Look for labeled 8x12 matrix (rows A..H anywhere in sheet, e.g., BioTek Gen5, Tecan, SoftMax Pro)
  for (let startRow = 0; startRow <= grid.length - 8; startRow++) {
    for (let labelCol = 0; labelCol <= 3; labelCol++) {
      let matches = 0;
      for (let r = 0; r < 8; r++) {
        const cell = (grid[startRow + r]?.[labelCol] ?? "").trim().toUpperCase();
        if (cell === ROWS[r]) matches++;
      }
      if (matches === 8) {
        // Check that at least 12 values exist to the right across the 8x12 block
        let numericCells = 0;
        for (let r = 0; r < 8; r++) {
          const rowArr = grid[startRow + r] ?? [];
          for (let c = 0; c < 12; c++) {
            const val = parseNum(rowArr[labelCol + 1 + c]);
            if (val !== null) {
              numericCells++;
              wells[r * 12 + c].signal = val;
            }
          }
        }
        if (numericCells >= 8) {
          applyDefaultLayout(wells);
          return {
            formatDetected:
              startRow > 2 ? "Instrument 8x12 block (BioTek/Tecan/SoftMax)" : "Labeled 8x12 plate matrix",
            wells,
            populatedCount: numericCells,
            warnings,
          };
        }
      }
    }
  }

  // Strategy 2: Tidy / long-format table (header row containing "well" + numeric signal column)
  for (let headerIdx = 0; headerIdx < Math.min(grid.length, 20); headerIdx++) {
    const hdr = grid[headerIdx].map((h) => h.trim().toLowerCase());
    const wellCol = hdr.findIndex((h) => h === "well" || h === "well_id" || h === "well id" || h === "position");
    const sigCol = hdr.findIndex((h) =>
      ["signal", "od", "od450", "absorbance", "rfu", "rlu", "value", "raw", "reading"].includes(h),
    );
    if (wellCol >= 0 && sigCol >= 0) {
      const roleCol = hdr.findIndex((h) => ["role", "type", "well_type"].includes(h));
      const sampleCol = hdr.findIndex((h) => ["sample", "sample_id", "sample id", "name", "id"].includes(h));
      const concCol = hdr.findIndex((h) => ["conc", "concentration", "nominal", "std_conc"].includes(h));
      const dilCol = hdr.findIndex((h) => ["dilution", "df", "dilution_factor"].includes(h));

      let populated = 0;
      let hasExplicitRoles = false;
      for (let r = headerIdx + 1; r < grid.length; r++) {
        const row = grid[r];
        if (!row || row.length === 0) continue;
        const pos = parseWellId(row[wellCol] ?? "");
        if (!pos) continue;
        const val = parseNum(row[sigCol]);
        if (val === null) continue;
        const w = wells[pos.row * 12 + pos.col];
        w.signal = val;
        populated++;

        const roleParsed = roleCol >= 0 ? normalizeRole(row[roleCol] ?? "") : null;
        if (roleParsed) {
          w.role = roleParsed;
          hasExplicitRoles = true;
        }
        if (sampleCol >= 0 && row[sampleCol]) {
          w.sampleId = row[sampleCol].trim();
        }
        if (concCol >= 0) {
          const c = parseNum(row[concCol]);
          if (c !== null && c >= 0) {
            w.concentration = c;
            if (!roleParsed) {
              w.role = c === 0 ? "blank" : "standard";
              hasExplicitRoles = true;
            }
          }
        }
        if (dilCol >= 0) {
          const d = parseNum(row[dilCol]);
          if (d !== null && d > 0) w.dilution = d;
        }
        if (hasExplicitRoles && w.role === "empty") {
          w.role = "unknown";
          if (!w.sampleId) w.sampleId = w.id;
        }
      }

      if (populated > 0) {
        if (!hasExplicitRoles) {
          applyDefaultLayout(wells);
          warnings.push("No role column found; applied default cols 1-2 standard curve layout.");
        }
        return {
          formatDetected: "Tidy well-level CSV/table",
          wells,
          populatedCount: populated,
          warnings,
        };
      }
    }
  }

  // Strategy 3: Plain headerless full or partial plate numeric grid (e.g. 8x12 or 8x6 copied from Excel)
  let candidateRows = grid.filter((row) => {
    const nums = row.slice(0, 12).filter((cell) => parseNum(cell) !== null).length;
    return nums >= 2;
  });

  // Drop leading 1..N column-index header row if user copied column headers from Excel
  if (candidateRows.length >= 5) {
    const firstNums = candidateRows[0].slice(0, 12).map(parseNum).filter((n): n is number => n !== null);
    const isColHeader =
      firstNums.length >= 2 && firstNums.every((n, i) => n === i + 1);
    if (isColHeader) {
      candidateRows = candidateRows.slice(1);
    }
  }

  if (candidateRows.length >= 4) {
    const rowSlice = candidateRows.slice(0, 8);
    let populated = 0;
    let maxCols = 0;
    for (let r = 0; r < rowSlice.length; r++) {
      const row = rowSlice[r];
      // Preserve column positions when individual wells are blank
      for (let c = 0; c < Math.min(row.length, 12); c++) {
        const val = parseNum(row[c]);
        if (val !== null) {
          wells[r * 12 + c].signal = val;
          populated++;
          if (c + 1 > maxCols) maxCols = c + 1;
        }
      }
    }
    if (populated >= 8) {
      applyDefaultLayout(wells);
      const shape = `${rowSlice.length}x${maxCols}`;
      warnings.push(`Parsed raw ${shape} numeric grid; verify standard layout in cols 1-2 or use Serial Dilution.`);
      return {
        formatDetected: maxCols === 12 && rowSlice.length === 8 ? "Raw 8x12 numeric grid" : `Partial ${shape} numeric grid`,
        wells,
        populatedCount: populated,
        warnings,
      };
    }
  }

  throw new Error(
    "Could not locate an 8x12 plate matrix (A-H x 1-12) or a tidy Well/Signal table in this file.",
  );
}

export function parsePlateText(text: string): ParsedPlateImport {
  const clean = text.replace(/^\uFEFF/, "");
  const delim = detectDelimiter(clean);
  const grid = clean.split(/\r?\n/).map((line) => splitDelimitedLine(line, delim));
  return parsePlateRows(grid);
}

export async function parsePlateFile(file: File): Promise<ParsedPlateImport> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".xlsx")) {
    const { default: readXlsxFile } = await import("read-excel-file/browser");
    const sheets = await readXlsxFile(file);
    let lastError: Error | null = null;
    for (const sheet of sheets) {
      const grid = sheet.data.map((row) =>
        row.map((cell) => (cell === null || cell === undefined ? "" : String(cell))),
      );
      try {
        return parsePlateRows(grid);
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }
    throw lastError ?? new Error("No valid 96-well plate sheet found in workbook.");
  }
  const text = await file.text();
  return parsePlateText(text);
}

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Fallback deterministic fingerprint for non-secure test contexts
  const bytes = new Uint8Array(buffer);
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
