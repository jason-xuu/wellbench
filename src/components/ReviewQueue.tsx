import React from "react";
import type { PlateReviewQueue, ReviewSuggestion } from "../lib/advisor";
import type { CurveModel } from "../lib/types";

interface ReviewQueueProps {
  queue: PlateReviewQueue;
  onExcludeWell: (wellId: string) => void;
  onSwitchModel: (model: CurveModel) => void;
  onHoverWells: (wellIds: string[]) => void;
  onSelectWells: (wellIds: string[]) => void;
  onQuickCopyExcel: () => void;
}

export const ReviewQueue: React.FC<ReviewQueueProps> = ({
  queue,
  onExcludeWell,
  onSwitchModel,
  onHoverWells,
  onSelectWells,
  onQuickCopyExcel,
}) => {
  const actionable = queue.items.filter((i) => i.excludeWellId || i.switchModel);
  const infoOnly = queue.items.filter((i) => !i.excludeWellId && !i.switchModel);

  const handleAction = (item: ReviewSuggestion) => {
    if (item.excludeWellId) onExcludeWell(item.excludeWellId);
    else if (item.switchModel) onSwitchModel(item.switchModel);
  };

  return (
    <section className={`review-strip${queue.ready ? " ready" : ""}`} aria-label="Plate QC review queue">
      <div className="review-head">
        <div className="review-title">
          {queue.ready ? (
            <span className="badge badge-pass">✓ QC READY</span>
          ) : (
            <span className="badge badge-warn">▲ REVIEW ({actionable.length})</span>
          )}
          <span>{queue.headline}</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {infoOnly.map((item) => (
            <button
              key={item.id}
              type="button"
              className="btn btn-sm"
              title={item.detail}
              onMouseEnter={() => onHoverWells(item.targetWellIds)}
              onMouseLeave={() => onHoverWells([])}
              onClick={() => item.targetWellIds.length > 0 && onSelectWells(item.targetWellIds)}
            >
              {item.title}
            </button>
          ))}
          {queue.ready && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onQuickCopyExcel}>
              Copy Results for Excel
            </button>
          )}
        </div>
      </div>

      {actionable.length > 0 && (
        <div className="review-items">
          {actionable.map((item) => (
            <div
              key={item.id}
              className={`review-row${item.severity === "warn" ? " warn" : ""}`}
              onMouseEnter={() => onHoverWells(item.targetWellIds)}
              onMouseLeave={() => onHoverWells([])}
            >
              <div className="review-row-text">
                <strong>{item.title}</strong>
                <span>{item.detail}</span>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                {item.targetWellIds.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onSelectWells(item.targetWellIds)}
                  >
                    Inspect
                  </button>
                )}
                {item.actionLabel && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => handleAction(item)}
                  >
                    {item.actionLabel}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
