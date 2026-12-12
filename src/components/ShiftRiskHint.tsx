import type { ShiftRisk } from "../lib/shiftRisk";
import { UndoIcon } from "./Icons";

interface ShiftRiskHintProps {
  risk: ShiftRisk | null;
  leadDays: number | null;
}

/**
 * Live creation-time forecast shown in the new-task form. It mirrors the model
 * card: lead time dominates, urgency and recurrence reduce risk.
 */
export default function ShiftRiskHint({ risk, leadDays }: ShiftRiskHintProps) {
  if (!risk) {
    return (
      <div className="shift-risk shift-risk--empty">
        <span className="shift-risk__eyebrow">Reschedule forecast</span>
        <p className="shift-risk__verdict">
          Add a date and time to estimate whether this task slips.
        </p>
      </div>
    );
  }

  const tone = risk.willShift
    ? "warn"
    : risk.band === "moderate"
      ? "watch"
      : "calm";

  const verdict = risk.willShift
    ? "You’ll probably shift this date."
    : risk.band === "moderate"
      ? "This one could slip — worth a glance."
      : "Likely to stay on schedule.";

  const leadLabel =
    leadDays === null
      ? ""
      : `${leadDays} day${leadDays === 1 ? "" : "s"} of lead time · `;

  return (
    <div className={`shift-risk is-${tone}`}>
      <span className="shift-risk__icon" aria-hidden="true">
        <UndoIcon />
      </span>
      <div className="shift-risk__body">
        <div className="shift-risk__head">
          <span className="shift-risk__eyebrow">Reschedule forecast</span>
          <span className="shift-risk__value">
            {risk.percent}% · {risk.band}
          </span>
        </div>
        <p className="shift-risk__verdict">{verdict}</p>
        <div className="shift-risk__meter" aria-hidden="true">
          <span
            style={{ width: `${Math.min(100, Math.max(3, risk.percent))}%` }}
          />
        </div>
        <p className="shift-risk__detail">
          {leadLabel}
          {risk.bandDescription}
          {risk.clamped ? " · input clamped to training range" : ""}
        </p>
      </div>
    </div>
  );
}
