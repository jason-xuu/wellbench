import { evalCurve } from "./curveFit";
import type { PlateAnalysis, PlateDataset } from "./types";

function csvCell(val: unknown): string {
  if (val === null || val === undefined) return "";
  const s = String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function fmt(v: number | null, digits = 4): string {
  if (v === null || !Number.isFinite(v)) return "";
  return Number(v.toPrecision(digits)).toString();
}

export function buildResultsCsv(dataset: PlateDataset, analysis: PlateAnalysis): string {
  const { fit, limits, standards, samples } = analysis;
  const s = dataset.settings;
  const lines: string[] = [];

  lines.push(`# WellBench Local Assay QC Export`);
  lines.push(`# Assay,${csvCell(dataset.name)}`);
  lines.push(`# Source,${csvCell(dataset.sourceLabel)}`);
  lines.push(`# Source_SHA256,${csvCell(dataset.sourceHash)}`);
  lines.push(`# Model,${fit.fittedModel.toUpperCase()}`);
  lines.push(`# Weighting,${fit.weighting}`);
  lines.push(`# Blank_Subtracted,${s.subtractBlank}`);
  lines.push(`# R_Squared,${fit.rSquared.toFixed(6)}`);
  lines.push(`# RMSE,${fmt(fit.rmse, 5)}`);
  lines.push(`# AICc,${Number.isFinite(fit.aicc) ? fit.aicc.toFixed(2) : ""}`);
  lines.push(`# Bottom_A,${fmt(fit.params.bottom, 5)}`);
  lines.push(`# Top_D,${fmt(fit.params.top, 5)}`);
  lines.push(`# EC50_${s.concUnit},${fmt(fit.trueEc50, 5)}`);
  lines.push(`# Hill_B,${fmt(fit.params.hill, 5)}`);
  if (fit.fittedModel === "5pl") lines.push(`# Asymmetry_G,${fmt(fit.params.asymmetry, 5)}`);
  lines.push(`# LOD_${s.concUnit},${fmt(limits.lodConc, 5)}`);
  lines.push(`# LOQ_${s.concUnit},${fmt(limits.loqConc, 5)}`);
  lines.push(`# LLOQ_${s.concUnit},${fmt(limits.lloq, 5)}`);
  lines.push(`# ULOQ_${s.concUnit},${fmt(limits.uloq, 5)}`);
  lines.push("");

  lines.push("## SAMPLES_AND_QC");
  lines.push(
    [
      "SampleID",
      "Role",
      "ActiveWells",
      "ExcludedWells",
      `MeanSignal_${s.signalUnit}`,
      "SD",
      "CV_Pct",
      `InterpolatedConc_${s.concUnit}`,
      "Dilution",
      `FinalConc_${s.concUnit}`,
      "QC_Recovery_Pct",
      "RangeStatus",
      "QCStatus",
      "Flags",
    ].join(","),
  );

  for (const r of samples) {
    lines.push(
      [
        r.sampleId,
        r.role,
        r.activeWellIds.join(";"),
        r.excludedWellIds.join(";"),
        fmt(r.meanSignal, 5),
        fmt(r.sdSignal, 4),
        r.cvPct !== null ? r.cvPct.toFixed(2) : "",
        fmt(r.interpolatedConc, 5),
        r.dilution,
        fmt(r.finalConc, 5),
        r.qcRecoveryPct !== null ? r.qcRecoveryPct.toFixed(2) : "",
        r.rangeStatus,
        r.qcStatus,
        r.flags.join("; "),
      ]
        .map(csvCell)
        .join(","),
    );
  }

  lines.push("");
  lines.push("## STANDARDS_RECOVERY");
  lines.push(
    [
      "Level",
      "ActiveWells",
      `NominalConc_${s.concUnit}`,
      `MeanSignal_${s.signalUnit}`,
      "PredictedSignal",
      "CV_Pct",
      `BackCalcConc_${s.concUnit}`,
      "Recovery_Pct",
      "Status",
    ].join(","),
  );

  for (const st of standards) {
    lines.push(
      [
        st.levelId,
        st.activeWellIds.join(";"),
        fmt(st.nominalConc, 5),
        fmt(st.meanSignal, 5),
        fmt(st.predictedSignal, 5),
        st.cvPct !== null ? st.cvPct.toFixed(2) : "",
        fmt(st.backCalcConc, 5),
        st.recoveryPct !== null ? st.recoveryPct.toFixed(2) : "",
        st.status,
      ]
        .map(csvCell)
        .join(","),
    );
  }

  return lines.join("\n") + "\n";
}

export function buildResultsTsv(dataset: PlateDataset, analysis: PlateAnalysis): string {
  const s = dataset.settings;
  const header = [
    "SampleID",
    "Role",
    "Wells",
    `Mean_${s.signalUnit}`,
    "CV_Pct",
    `Interp_${s.concUnit}`,
    "Dilution",
    `Final_${s.concUnit}`,
    "Range",
    "QC",
    "Notes",
  ].join("\t");
  const rows = analysis.samples.map((r) =>
    [
      r.sampleId,
      r.role.toUpperCase(),
      r.activeWellIds.join(","),
      fmt(r.meanSignal, 5),
      r.cvPct !== null ? r.cvPct.toFixed(2) : "",
      fmt(r.interpolatedConc, 4),
      r.dilution,
      fmt(r.finalConc, 4),
      r.rangeStatus,
      r.qcStatus,
      r.flags.join("; ") || (r.qcRecoveryPct !== null ? `Recovery ${r.qcRecoveryPct.toFixed(1)}%` : "OK"),
    ].join("\t"),
  );
  return [header, ...rows].join("\n");
}

export function buildRawPlateCsv(dataset: PlateDataset): string {
  const rows = ["A", "B", "C", "D", "E", "F", "G", "H"];
  const lines = [
    `Software,WellBench Demo Reader Export`,
    `Assay,${csvCell(dataset.name)}`,
    `Read,${csvCell(dataset.settings.signalUnit)}`,
    "",
    ",1,2,3,4,5,6,7,8,9,10,11,12",
  ];
  for (let r = 0; r < 8; r++) {
    const vals = [rows[r]];
    for (let c = 0; c < 12; c++) {
      const sig = dataset.wells[r * 12 + c].signal;
      vals.push(sig !== null ? String(sig) : "");
    }
    lines.push(vals.join(","));
  }
  return lines.join("\n") + "\n";
}

export function downloadBlob(filename: string, content: string | Blob, mime = "text/plain;charset=utf-8"): void {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCurveSvg(svgEl: SVGSVGElement | null, baseName: string): boolean {
  if (!svgEl) return false;
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", "620");
  clone.setAttribute("height", "310");
  const serialized = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
  const slug = baseName.replace(/[^a-z0-9_-]+/gi, "_").toLowerCase();
  downloadBlob(`${slug}_curve.svg`, serialized, "image/svg+xml;charset=utf-8");
  return true;
}

export async function downloadLabQcPdf(dataset: PlateDataset, analysis: PlateAnalysis): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "letter" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 36;
  const { fit, limits, standards, samples } = analysis;
  const s = dataset.settings;

  // Header bar (Okabe-Ito deep navy + scientific blue/green accents)
  doc.setFillColor(16, 24, 34);
  doc.rect(0, 0, pageW, 54, "F");
  doc.setTextColor(237, 242, 247);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("WellBench | Assay Quality Control Report", margin, 25);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(158, 215, 197);
  doc.text(
    `Local browser calculation (0 bytes uploaded)  |  Source: ${dataset.sourceLabel}  |  SHA-256: ${dataset.sourceHash}`,
    margin,
    41,
  );

  // Assay title + timestamp
  let y = 74;
  doc.setTextColor(18, 26, 23);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(dataset.name, margin, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(82, 96, 91);
  doc.text(`Generated: ${new Date().toLocaleString()}`, pageW - margin, y, { align: "right" });

  // KPI strip
  y += 12;
  const kpis = [
    ["Model / Weight", `${fit.fittedModel.toUpperCase()} (${fit.weighting})`],
    ["R^2 / RMSE", `${fit.rSquared.toFixed(4)} / ${fmt(fit.rmse, 3)}`],
    ["EC50", fit.trueEc50 !== null ? `${fmt(fit.trueEc50, 3)} ${s.concUnit}` : "-"],
    ["LOD (3.3 SD)", limits.lodConc !== null ? `${fmt(limits.lodConc, 3)} ${s.concUnit}` : "-"],
    ["LLOQ..ULOQ", limits.lloq !== null && limits.uloq !== null ? `${fmt(limits.lloq, 2)}..${fmt(limits.uloq, 2)}` : "-"],
    ["Stds / Flagged", `${analysis.summary.standardsPassed}/${analysis.summary.standardsTotal} OK  |  ${analysis.summary.samplesWarn + analysis.summary.samplesFail} flag`],
  ];
  const cellW = (pageW - margin * 2) / kpis.length;
  doc.setDrawColor(209, 218, 213);
  kpis.forEach(([label, val], idx) => {
    const x = margin + idx * cellW;
    doc.setFillColor(248, 250, 249);
    doc.rect(x, y, cellW, 32, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    doc.setTextColor(105, 120, 114);
    doc.text(label.toUpperCase(), x + 5, y + 11);
    doc.setFont("courier", "bold");
    doc.setFontSize(8);
    doc.setTextColor(18, 26, 23);
    doc.text(val, x + 5, y + 24);
  });

  y += 46;

  // Left half: Vector 96-well heatmap; Right half: Vector standard curve
  const leftX = margin;
  const boxH = 148;
  const halfW = (pageW - margin * 2 - 14) / 2;

  // Plate box
  doc.setDrawColor(209, 218, 213);
  doc.setFillColor(255, 255, 255);
  doc.rect(leftX, y, halfW, boxH, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(18, 26, 23);
  doc.text(`96-Well Plate Heatmap (${s.signalUnit})`, leftX + 8, y + 14);

  const vals = dataset.wells.map((w) => w.signal).filter((v): v is number => v !== null);
  const minS = vals.length ? Math.min(...vals) : 0;
  const maxS = vals.length ? Math.max(...vals) : 1;
  const spanS = Math.max(maxS - minS, 1e-6);

  const gridX0 = leftX + 20;
  const gridY0 = y + 28;
  const stepX = (halfW - 28) / 12;
  const stepY = (boxH - 38) / 8;
  const rowLabels = ["A", "B", "C", "D", "E", "F", "G", "H"];

  doc.setFont("courier", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(110, 122, 117);
  for (let c = 0; c < 12; c++) {
    doc.text(String(c + 1), gridX0 + c * stepX + stepX / 2, gridY0 - 4, { align: "center" });
  }
  for (let r = 0; r < 8; r++) {
    doc.text(rowLabels[r], gridX0 - 8, gridY0 + r * stepY + stepY / 2 + 2, { align: "center" });
    for (let c = 0; c < 12; c++) {
      const w = dataset.wells[r * 12 + c];
      const cx = gridX0 + c * stepX + stepX / 2;
      const cy = gridY0 + r * stepY + stepY / 2;
      const rad = Math.min(stepX, stepY) * 0.38;
      if (w.signal !== null) {
        const t = Math.max(0, Math.min(1, (w.signal - minS) / spanS));
        const cr = Math.round(240 - t * 230);
        const cg = Math.round(246 - t * 182);
        const cb = Math.round(245 - t * 180);
        doc.setFillColor(cr, cg, cb);
      } else {
        doc.setFillColor(246, 248, 247);
      }
      doc.setDrawColor(w.excluded ? 184 : 165, w.excluded ? 44 : 180, w.excluded ? 30 : 175);
      doc.circle(cx, cy, rad, "FD");
    }
  }

  // Right half: Vector standard curve
  const rightX = leftX + halfW + 14;
  doc.setDrawColor(209, 218, 213);
  doc.setFillColor(255, 255, 255);
  doc.rect(rightX, y, halfW, boxH, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(18, 26, 23);
  doc.text(`Standard Curve (${fit.fittedModel.toUpperCase()}, log10 ${s.concUnit})`, rightX + 8, y + 14);

  const px0 = rightX + 34;
  const py0 = y + 24;
  const pw = halfW - 46;
  const ph = boxH - 44;

  const nonZeroStds = standards.filter((st) => st.nominalConc > 0);
  if (nonZeroStds.length >= 2) {
    const xs = nonZeroStds.map((st) => st.nominalConc);
    const ys = nonZeroStds.map((st) => st.meanSignal);
    const lMin = Math.log10(Math.min(...xs)) - 0.2;
    const lMax = Math.log10(Math.max(...xs)) + 0.2;
    const yLo = Math.min(...ys, fit.params.bottom) * 0.95;
    const yHi = Math.max(...ys, fit.params.top) * 1.04;
    const ySpan = Math.max(yHi - yLo, 1e-6);

    const sx = (c: number) => px0 + ((Math.log10(Math.max(c, 1e-9)) - lMin) / Math.max(lMax - lMin, 1e-6)) * pw;
    const sy = (v: number) => py0 + (1 - (v - yLo) / ySpan) * ph;

    doc.setDrawColor(200, 210, 206);
    doc.rect(px0, py0, pw, ph, "S");

    // Curve segments (Okabe-Ito deep blue #0072B2)
    doc.setDrawColor(0, 114, 178);
    doc.setLineWidth(1.3);
    let prev: [number, number] | null = null;
    for (let i = 0; i <= 70; i++) {
      const cVal = Math.pow(10, lMin + (i / 70) * (lMax - lMin));
      const yVal = evalCurve(fit.fittedModel, fit.params, cVal);
      if (!Number.isFinite(yVal)) continue;
      const cur: [number, number] = [px0 + (i / 70) * pw, Math.max(py0, Math.min(py0 + ph, sy(yVal)))];
      if (prev) doc.line(prev[0], prev[1], cur[0], cur[1]);
      prev = cur;
    }

    // Standard points
    doc.setLineWidth(0.7);
    for (const st of nonZeroStds) {
      const cx = sx(st.nominalConc);
      const cy = Math.max(py0, Math.min(py0 + ph, sy(st.meanSignal)));
      doc.setFillColor(st.passRecovery ? 0 : 213, st.passRecovery ? 114 : 94, st.passRecovery ? 178 : 0);
      doc.circle(cx, cy, 2.3, "F");
    }

    doc.setFont("courier", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(95, 108, 103);
    doc.text(fmt(yHi, 3), px0 - 3, py0 + 5, { align: "right" });
    doc.text(fmt(yLo, 3), px0 - 3, py0 + ph, { align: "right" });
    doc.text(fmt(Math.min(...xs), 2), px0, py0 + ph + 10);
    doc.text(fmt(Math.max(...xs), 2), px0 + pw, py0 + ph + 10, { align: "right" });
  }

  // Standards Recovery Table
  y += boxH + 18;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(18, 26, 23);
  doc.text("Standards Back-Calculation Recovery", margin, y);
  y += 8;

  const stdCols = [margin, margin + 62, margin + 124, margin + 190, margin + 258, margin + 318, margin + 388, margin + 462];
  const stdHdrs = ["Level", "Wells", `Nominal`, `Mean ${s.signalUnit}`, "%CV", "Back-Calc", "Recovery", "Status"];
  doc.setFillColor(242, 245, 243);
  doc.rect(margin, y, pageW - margin * 2, 15, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(75, 90, 84);
  stdHdrs.forEach((h, i) => doc.text(h, stdCols[i] + 3, y + 10.5));
  y += 16;

  doc.setFont("courier", "normal");
  doc.setFontSize(7.5);
  for (const st of standards) {
    doc.setTextColor(18, 26, 23);
    const valsRow = [
      st.levelId,
      st.activeWellIds.join(","),
      fmt(st.nominalConc, 4),
      fmt(st.meanSignal, 4),
      st.cvPct !== null ? `${st.cvPct.toFixed(1)}%` : "-",
      fmt(st.backCalcConc, 3),
      st.recoveryPct !== null ? `${st.recoveryPct.toFixed(1)}%` : "-",
      st.status,
    ];
    valsRow.forEach((v, i) => {
      if (i === 7) {
        if (st.status === "PASS") doc.setTextColor(25, 116, 73);
        else if (st.status === "WARN") doc.setTextColor(166, 93, 7);
        else doc.setTextColor(184, 44, 30);
      }
      doc.text(v, stdCols[i] + 3, y + 9);
    });
    doc.setDrawColor(232, 237, 235);
    doc.line(margin, y + 12.5, pageW - margin, y + 12.5);
    y += 13;
  }

  // Unknowns & QC table
  y += 14;
  if (y > pageH - 90) {
    doc.addPage();
    y = 42;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(18, 26, 23);
  doc.text(`Sample Quantitation & QC Summary (${samples.length} samples)`, margin, y);
  y += 8;

  const smpCols = [margin, margin + 74, margin + 126, margin + 186, margin + 236, margin + 298, margin + 332, margin + 402, margin + 450];
  const smpHdrs = ["Sample", "Wells", "Mean", "%CV", "Interp", "Dil", `Final (${s.concUnit})`, "QC", "Notes"];

  const drawSampleHeader = (yPos: number) => {
    doc.setFillColor(242, 245, 243);
    doc.rect(margin, yPos, pageW - margin * 2, 15, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(75, 90, 84);
    smpHdrs.forEach((h, i) => doc.text(h, smpCols[i] + 2, yPos + 10.5));
  };

  drawSampleHeader(y);
  y += 16;

  doc.setFont("courier", "normal");
  doc.setFontSize(7.3);
  for (const row of samples) {
    if (y > pageH - 42) {
      doc.addPage();
      y = 40;
      drawSampleHeader(y);
      y += 16;
      doc.setFont("courier", "normal");
      doc.setFontSize(7.3);
    }
    const valsRow = [
      row.sampleId.slice(0, 12),
      row.activeWellIds.join(",").slice(0, 9),
      fmt(row.meanSignal, 4),
      row.cvPct !== null ? `${row.cvPct.toFixed(1)}%` : "-",
      fmt(row.interpolatedConc, 3),
      `${row.dilution}x`,
      fmt(row.finalConc, 3),
      row.qcStatus,
      (row.flags.join("; ") || (row.qcRecoveryPct !== null ? `Rec ${row.qcRecoveryPct.toFixed(0)}%` : "OK")).slice(0, 24),
    ];
    valsRow.forEach((v, i) => {
      if (i === 7) {
        if (row.qcStatus === "PASS") doc.setTextColor(25, 116, 73);
        else if (row.qcStatus === "WARN") doc.setTextColor(166, 93, 7);
        else doc.setTextColor(184, 44, 30);
      } else {
        doc.setTextColor(18, 26, 23);
      }
      doc.text(v, smpCols[i] + 2, y + 9);
    });
    doc.setDrawColor(235, 240, 238);
    doc.line(margin, y + 12, pageW - margin, y + 12);
    y += 12.5;
  }

  const slug = dataset.name.replace(/[^a-z0-9_-]+/gi, "_").toLowerCase();
  doc.save(`${slug}_qc_report.pdf`);
}
