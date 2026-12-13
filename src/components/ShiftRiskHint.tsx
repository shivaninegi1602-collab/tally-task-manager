import { plainShiftVerdict, type ShiftRisk } from "../lib/shiftRisk";
import { UndoIcon } from "./Icons";

interface ShiftRiskHintProps {
  risk: ShiftRisk | null;
  leadDays: number | null;
}

/**
 * Live creation-time forecast shown in the new-task form. The headline is a
 * plain sentence; the number and model details stay behind "Why this?".
 */
export default function ShiftRiskHint({ risk, leadDays }: ShiftRiskHintProps) {
  if (!risk) {
    return (
      <div className="shift-risk shift-risk--empty">
        <span className="shift-risk__eyebrow">Will this date slip?</span>
        <p className="shift-risk__headline">Add a date and time to find out.</p>
      </div>
    );
  }

  const plain = plainShiftVerdict(risk, leadDays);
  const chance =
    risk.percent < 1 ? "less than 1%" : `${Math.round(risk.percent)}%`;

  return (
    <div className={`shift-risk is-${plain.tone}`}>
      <span className="shift-risk__icon" aria-hidden="true">
        <UndoIcon />
      </span>
      <div className="shift-risk__body">
        <p className="shift-risk__headline">{plain.headline}</p>
        <p className="shift-risk__reason">{plain.reason}</p>
        <details className="shift-risk__why">
          <summary>Why this?</summary>
          <p>
            Based on tasks like this one, there’s about a {chance} chance you
            move the date.
          </p>
          <ul>
            <li>Dates further ahead are moved more often.</li>
            <li>Urgent tasks are moved less often.</li>
            <li>Tasks that repeat are moved a little less often.</li>
          </ul>
          {risk.clamped && (
            <p className="shift-risk__fineprint">
              This date is far enough out that the estimate is only a rough
              guide.
            </p>
          )}
        </details>
      </div>
    </div>
  );
}
