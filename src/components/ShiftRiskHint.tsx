import { plainShiftVerdict, type ShiftRisk } from "../lib/shiftRisk";
import { UndoIcon } from "./Icons";

interface ShiftRiskHintProps {
  risk: ShiftRisk | null;
}

/**
 * Live creation-time forecast shown in the new-task form. It says, in everyday
 * words, whether the date is likely to hold or move — nothing else.
 */
export default function ShiftRiskHint({ risk }: ShiftRiskHintProps) {
  if (!risk) {
    return (
      <div className="shift-risk shift-risk--empty">
        <span className="shift-risk__eyebrow">Will this date slip?</span>
        <p className="shift-risk__headline">Add a date and time to find out.</p>
      </div>
    );
  }

  const plain = plainShiftVerdict(risk);

  return (
    <div className={`shift-risk is-${plain.tone}`}>
      <span className="shift-risk__icon" aria-hidden="true">
        <UndoIcon />
      </span>
      <div className="shift-risk__body">
        <p className="shift-risk__headline">{plain.headline}</p>
      </div>
    </div>
  );
}
