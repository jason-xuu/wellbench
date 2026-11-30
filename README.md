# WellBench

Browser-local 96-well ELISA and dose-response assay QC workbench. Parses raw plate-reader files (BioTek Gen5, Tecan, SoftMax Pro, tidy CSV, and XLSX), fits weighted 4PL/5PL standard curves, flags replicate CV and range violations, and exports clean CSV, vector SVG, and PDF lab reports.

Every calculation runs inside browser memory. Zero bytes are uploaded to any server, and the app works offline once loaded.

## What it does

- **Multi-format reader import**: Auto-detects labeled 8x12 blocks inside messy instrument exports (metadata preamble + A-H / 1-12 matrix), headerless 8x12 numeric grids, tidy well-level CSV/TSV tables, and multi-sheet `.xlsx` workbooks. Computes a local SHA-256 fingerprint of each imported file for audit trails.
- **Weighted nonlinear regression**: Pure TypeScript Levenberg-Marquardt solver with log-reparameterized positive bounds and multi-start initialization:
  - 4PL logistic (`bottom`, `top`, `EC50`, `Hill slope`), supporting both ascending sandwich and descending competitive immunoassays
  - 5PL asymmetric logistic (`asymmetry G`), reporting both inflection `C` and true `EC50`
  - Selectable `1/Y^2`, `1/Y`, and unweighted least squares
  - Side-by-side `R^2`, `RMSE`, and `AICc` model comparison, plus automatic linear fallback when standard curves have fewer than 4 nonzero levels or fail to constrain asymptotes
- **Bioanalytical QC diagnostics**:
  - ICH Q2(R1) blank-based `LOB` (1.645 SD), `LOD` (3.3 SD), and `LOQ` (10 SD) mapped through the inverse curve
  - Empirical `LLOQ` and `ULOQ` from passing standards (default 80-120% back-calculation recovery)
  - Per-sample replicate `%CV`, dilution factor scaling, `< LLOQ` / `> ULOQ` range flags, QC control recovery, and plate edge-well drift check
- **Interactive 96-well microplate UI**:
  - Perceptually uniform, colorblind-safe heatmap scales (`Mono Blue`, `Cividis`, `Batlow`) with pre-attentive QC warning/fail corner markers and redundant status glyphs (`OK`, `!`, `X`)
  - Okabe-Ito CVD-safe categorical and semantic status palette on a low-glare positive-polarity benchtop canvas
  - Glass-box review queue: runs leave-one-out checks on replicated standards and Burnham-Anderson `AICc` model comparisons (`delta AICc <= -4`), surfacing exact RMSE/R^2 deltas with 1-click approval (never silently mutates data)
  - Global `Cmd+V` / `Ctrl+V` clipboard paste directly from Excel or Google Sheets, full `Cmd+Z` / `Cmd+Shift+Z` undo/redo stack, automatic local session persistence, and reusable 96-well layout templates
  - Hover-linked well-to-curve crosshairs, back-calculation `% Recovery` plot, and aligned `LLOQ..ULOQ` range-position bars in the QC table
- **Local exports**:
  - 1-click Copy for Excel / Benchling (tab-separated clipboard)
  - Results + standards recovery CSV with full curve metadata
  - Publication-ready vector SVG standard curve
  - Vector PDF Lab QC Report (plate heatmap, curve plot, parameter table, standards recovery, and sample flags)

## Quick start

```bash
npm install
npm test
npm run dev
```

Build production bundle:

```bash
npm run build
npm run preview
```

## Optional Pro waitlist hook

By default, the Pro Batch Mode request form opens a prefilled `mailto:` draft so the app makes zero outbound network calls. To route requests to a Formspree or custom webhook endpoint instead, set:

```bash
VITE_WAITLIST_ENDPOINT=https://formspree.io/f/your-id
```

## Architecture

- `src/lib/curveFit.ts`: Weighted 4PL/5PL Levenberg-Marquardt optimizer, closed-form curve inversion, linear fallback, and AICc scoring
- `src/lib/analysis.ts`: Blank handling, standard recovery checks, ICH Q2(R1) detection limits, replicate grouping, and QC flag rules
- `src/lib/parser.ts`: Delimited and multi-sheet `.xlsx` plate reader parsers plus Web Crypto SHA-256 hashing
- `src/lib/advisor.ts`: Glass-box leave-one-out standard outlier detector and AICc model selection advisor
- `src/lib/colormaps.ts`: Perceptually uniform sequential colormaps (`Mono Blue`, `Cividis`, `Batlow`) with WCAG luminance contrast
- `src/lib/storage.ts`: Local session autosave and reusable 96-well layout template persistence
- `src/lib/exporters.ts`: Clipboard TSV, CSV, vector SVG, and lazy-loaded `jsPDF` vector lab report builders
- `src/lib/samplePlates.ts`: Synthetic clean-room demo datasets (IL-6 4PL sandwich ELISA, TNF-alpha 5PL asymmetric RFU assay, Cortisol descending competitive ELISA)

## License

MIT
