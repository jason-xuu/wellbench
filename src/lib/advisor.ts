import { analyzePlate } from "./analysis";
import type { AnalysisSettings, CurveModel, PlateAnalysis, WellData } from "./types";

export type ReviewItemKind = "outlier_standard" | "model_upgrade" | "sample_flags" | "edge_drift";

export interface ReviewSuggestion {
  id: string;
  kind: ReviewItemKind;
  severity: "warn" | "info";
  title: string;
  detail: string;
  targetWellIds: string[];
  actionLabel?: string;
  excludeWellId?: string;
  switchModel?: CurveModel;
}

export interface PlateReviewQueue {
  ready: boolean;
  headline: string;
  items: ReviewSuggestion[];
}

export function buildReviewQueue(
  wells: WellData[],
  settings: AnalysisSettings,
  current: PlateAnalysis,
): PlateReviewQueue {
  const items: ReviewSuggestion[] = [];

  // 1. Glass-box leave-one-out outlier check on replicated standard wells
  // Only test wells inside standard levels that have >= 2 active replicates and elevated CV or failed recovery
  const suspectStdLevels = current.standards.filter(
    (s) =>
      s.nominalConc > 0 &&
      s.activeWellIds.length >= 2 &&
      ((s.cvPct !== null && s.cvPct > settings.cvThresholdPct * 0.65) || !s.passRecovery),
  );

  let bestCandidate: {
    wellId: string;
    levelId: string;
    oldRmse: number;
    newRmse: number;
    dropPct: number;
    oldR2: number;
    newR2: number;
    devPct: number;
  } | null = null;

  for (const level of suspectStdLevels) {
    const activeWells = level.activeWellIds
      .map((id) => wells.find((w) => w.id === id))
      .filter((w): w is WellData => Boolean(w && w.signal !== null));

    for (const candidate of activeWells) {
      const trialWells = wells.map((w) => (w.id === candidate.id ? { ...w, excluded: true } : w));
      const trial = analyzePlate(trialWells, settings);
      if (trial.fit.fittedModel !== current.fit.fittedModel) continue;

      const oldRmse = current.fit.rmse;
      const newRmse = trial.fit.rmse;
      if (oldRmse <= 1e-9) continue;
      const dropPct = ((oldRmse - newRmse) / oldRmse) * 100;

      // Require substantial, objective improvement (>= 25% RMSE reduction) to prevent false alarms
      if (dropPct >= 25 && (!bestCandidate || dropPct > bestCandidate.dropPct)) {
        const siblings = activeWells.filter((w) => w.id !== candidate.id);
        const sibMean =
          siblings.reduce((acc, w) => acc + (w.signal as number), 0) / Math.max(siblings.length, 1);
        const devPct =
          Math.abs(sibMean) > 1e-9 ? (((candidate.signal as number) - sibMean) / sibMean) * 100 : 0;

        bestCandidate = {
          wellId: candidate.id,
          levelId: level.levelId,
          oldRmse,
          newRmse,
          dropPct,
          oldR2: current.fit.rSquared,
          newR2: trial.fit.rSquared,
          devPct,
        };
      }
    }
  }

  if (bestCandidate) {
    const sign = bestCandidate.devPct >= 0 ? "+" : "";
    items.push({
      id: `outlier-${bestCandidate.wellId}`,
      kind: "outlier_standard",
      severity: "warn",
      title: `Standard outlier candidate: ${bestCandidate.wellId} (${bestCandidate.levelId})`,
      detail: `${sign}${bestCandidate.devPct.toFixed(1)}% vs replicate. Excluding lowers RMSE ${bestCandidate.oldRmse.toPrecision(3)} -> ${bestCandidate.newRmse.toPrecision(3)} (-${bestCandidate.dropPct.toFixed(0)}%, R^2 ${bestCandidate.oldR2.toFixed(4)} -> ${bestCandidate.newR2.toFixed(4)}).`,
      targetWellIds: [bestCandidate.wellId],
      actionLabel: `Exclude ${bestCandidate.wellId}`,
      excludeWellId: bestCandidate.wellId,
    });
  }

  // 2. Objective AICc model recommendation (delta AICc <= -4 is standard Burnham & Anderson threshold)
  const curFit = current.fit;
  const altModels: CurveModel[] = (["4pl", "5pl"] as CurveModel[]).filter((m) => m !== settings.model);
  for (const alt of altModels) {
    const altFit = current.comparisons[alt];
    if (altFit.usedFallback || !Number.isFinite(altFit.aicc) || !Number.isFinite(curFit.aicc)) continue;
    const deltaAicc = altFit.aicc - curFit.aicc;
    if (deltaAicc <= -4.0 && altFit.rmse < curFit.rmse * 0.92) {
      items.push({
        id: `model-${alt}`,
        kind: "model_upgrade",
        severity: "info",
        title: `${alt.toUpperCase()} fits this standard curve better`,
        detail: `AICc improves by ${Math.abs(deltaAicc).toFixed(1)} (${curFit.aicc.toFixed(1)} -> ${altFit.aicc.toFixed(1)}), RMSE ${curFit.rmse.toPrecision(3)} -> ${altFit.rmse.toPrecision(3)}.`,
        targetWellIds: [],
        actionLabel: `Switch to ${alt.toUpperCase()}`,
        switchModel: alt,
      });
      break;
    }
  }

  // 3. Flagged unknown / QC summary item so user can inspect them in one click
  const flaggedSamples = current.samples.filter((s) => s.qcStatus !== "PASS");
  if (flaggedSamples.length > 0) {
    const flaggedWells = flaggedSamples.flatMap((s) => s.activeWellIds);
    const names = flaggedSamples
      .slice(0, 4)
      .map((s) => s.sampleId)
      .join(", ");
    const extra = flaggedSamples.length > 4 ? ` +${flaggedSamples.length - 4} more` : "";
    items.push({
      id: "flagged-samples",
      kind: "sample_flags",
      severity: "info",
      title: `${flaggedSamples.length} sample${flaggedSamples.length === 1 ? "" : "s"} flagged for QC review`,
      detail: `${names}${extra}. Inspect CV and range flags before reporting.`,
      targetWellIds: flaggedWells,
    });
  }

  // 4. Edge-well drift warning if > 15%
  if (current.summary.edgeDriftPct !== null && Math.abs(current.summary.edgeDriftPct) > 15) {
    items.push({
      id: "edge-drift",
      kind: "edge_drift",
      severity: "warn",
      title: `Perimeter evaporation / edge effect (${current.summary.edgeDriftPct > 0 ? "+" : ""}${current.summary.edgeDriftPct.toFixed(1)}%)`,
      detail: "Outer wells deviate from interior unknown mean; check incubation sealing on rows A/H and cols 1/12.",
      targetWellIds: [],
    });
  }

  const blockingCount = items.filter((i) => i.kind === "outlier_standard" || i.kind === "model_upgrade").length;
  const ready = blockingCount === 0 && current.summary.standardsPassed === current.summary.standardsTotal;

  const headline = ready
    ? `Plate QC verified (${current.summary.standardsPassed}/${current.summary.standardsTotal} standards pass 80-120%). Ready for copy or export.`
    : `${items.length} review item${items.length === 1 ? "" : "s"} detected. Approve suggestions below or inspect wells directly.`;

  return { ready, headline, items };
}
