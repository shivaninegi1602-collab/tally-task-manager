import {
  plainShiftVerdict,
  realisticFinishDate,
  type ShiftRisk,
} from "../lib/shiftRisk";
import { formatForecastDate } from "../lib/storage";
import { UndoIcon } from "./Icons";

interface ShiftRiskHintProps {
  risk: ShiftRisk | null;
  leadDays: number | null;
  /** The date picked in the form, used for the realistic finish date. */
  deadline: string | null;
}

/**
 * Live creation-time forecast shown in the new-task form. It says in plain words
 * whether the date is likely to hold, the chance of finishing on time, what that
 * means, and how far dates like this usually move.
 */
export default function ShiftRiskHint({
  risk,
  leadDays,
  deadline,
}: ShiftRiskHintProps) {
  if (!risk) {
    return (
      <div className="shift-risk shift-risk--empty">
        <span className="shift-risk__eyebrow">Will this date slip?</span>
        <p className="shift-risk__headline">Add a date and time to find out.</p>
      </div>
    );
  }

  const plain = plainShiftVerdict(risk, leadDays);
  const finish = realisticFinishDate(deadline, plain.shiftDays);

  return (
    <div className={`shift-risk is-${plain.tone}`}>
      <span className="shift-risk__icon" aria-hidden="true">
        <UndoIcon />
      </span>
      <div className="shift-risk__body">
        <p className="shift-risk__headline">{plain.headline}</p>
        <p className="shift-risk__chance">{plain.chance}</p>
        <p className="shift-risk__meaning">{plain.meaning}</p>
        {plain.shift && (
          <p className="shift-risk__shift">
            {plain.shift}
            {finish
              ? ` A realistic finish date is ${formatForecastDate(finish)}.`
              : ""}
          </p>
        )}
      </div>
    </div>
  );
}
