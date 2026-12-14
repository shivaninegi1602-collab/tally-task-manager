import type { TaskPriority, TaskRepeat } from "./storage";

/**
 * Creation-time "will I reschedule this?" model.
 *
 * This is a TypeScript port of the logistic-regression scorer in
 * `todo-analysis/model/predict.mjs`. The coefficients below are copied from
 * `todo-analysis/model/model.json`, which remains the source of truth: retrain
 * there, then refresh `MODEL` here (and `predict.mjs` will stay in step).
 *
 * The model only uses fields that already exist on the new-task form, so it can
 * score a task the moment it is created without peeking at the outcome:
 *   - lead_days            due date − creation date
 *   - priority             low | medium | high | urgent (null treated as medium)
 *   - is_repeating         1 when the task has a recurrence rule
 *   - repeat_interval_days interval in days (0 for one-off tasks)
 */

export type ShiftBand = "low" | "moderate" | "high" | "very high";

export interface ShiftRiskDriver {
  feature: string;
  label: string;
  logOdds: number;
}

export interface ShiftRisk {
  /** Probability of rescheduling, 0..1. */
  probability: number;
  /** Same probability as a 0..100 percentage with one decimal. */
  percent: number;
  band: ShiftBand;
  bandDescription: string;
  /** True at the model's exported threshold. */
  willShift: boolean;
  /** Decision threshold exported with the model. */
  threshold: number;
  /** Share of tasks that were rescheduled in training. */
  baseRate: number;
  /** True when an input was outside the training range and got clamped. */
  clamped: boolean;
  topDrivers: ShiftRiskDriver[];
}

interface RiskBandDefinition {
  label: ShiftBand;
  min: number;
  max: number;
  description: string;
}

const MODEL = {
  baseRate: 0.2675,
  threshold: 0.2514,
  riskBands: [
    {
      label: "low",
      min: 0,
      max: 0.15,
      description: "unlikely to be rescheduled",
    },
    { label: "moderate", min: 0.15, max: 0.3, description: "worth a glance" },
    { label: "high", min: 0.3, max: 0.5, description: "plan a buffer" },
    { label: "very high", min: 0.5, max: 1, description: "likely to slip" },
  ] satisfies RiskBandDefinition[],
  featureRanges: {
    leadDays: [3, 21] as const,
    repeatIntervalDays: [0, 30] as const,
  },
  numeric: [
    {
      name: "lead_days",
      mean: 9.482,
      scale: 4.2883185516003826,
      coefficient: 0.5925016612566225,
    },
    {
      name: "is_repeating",
      mean: 0.45875,
      scale: 0.49829553228982487,
      coefficient: -0.23925131279712894,
    },
    {
      name: "repeat_interval_days",
      mean: 4.6095,
      scale: 8.372634576404252,
      coefficient: 0.006175491310807177,
    },
  ],
  priority: {
    low: -0.12848662441673384,
    medium: -0.2014421237093466,
    high: -0.08941476027499994,
    urgent: -0.4935714245664404,
  },
  intercept: -0.949421,
} as const;

const PRIORITY_LEVELS = Object.keys(MODEL.priority) as Array<
  keyof typeof MODEL.priority
>;

/** Convert a Tally repeat object ({ every, unit }) to an interval in days. */
export function repeatToDays(repeat: TaskRepeat | null): number {
  if (!repeat) return 0;
  const every = Math.max(1, Number(repeat.every) || 1);
  if (repeat.unit === "day") return every;
  if (repeat.unit === "week") return every * 7;
  if (repeat.unit === "month") return every * 30;
  return 0;
}

/**
 * Days from now until a task's date, matching the model's `lead_days` feature.
 * Returns null when the task has no usable date, because the model was never
 * trained on undated tasks.
 */
export function leadDaysUntil(
  deadline: string | null,
  now: number = Date.now(),
): number | null {
  if (!deadline) return null;
  const time = new Date(deadline).getTime();
  if (Number.isNaN(time)) return null;
  return Math.max(1, Math.ceil((time - now) / 86_400_000));
}

function bandFor(probability: number): RiskBandDefinition {
  for (const band of MODEL.riskBands) {
    if (probability >= band.min && probability < band.max) return band;
  }
  return MODEL.riskBands[MODEL.riskBands.length - 1];
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

function featureLabel(name: string, value: number): string {
  if (name === "lead_days") return "lead time";
  if (name === "is_repeating") return value ? "recurring task" : "one-off task";
  if (name === "repeat_interval_days") return "repeat interval";
  return name;
}

/** Score one task at creation time. */
export function scoreShiftRisk(input: {
  leadDays: number;
  priority: TaskPriority;
  repeat: TaskRepeat | null;
}): ShiftRisk {
  const level =
    input.priority && PRIORITY_LEVELS.includes(input.priority)
      ? input.priority
      : "medium";
  const interval = repeatToDays(input.repeat);

  const [leadMin, leadMax] = MODEL.featureRanges.leadDays;
  const [intervalMin, intervalMax] = MODEL.featureRanges.repeatIntervalDays;
  const lead = Math.min(Math.max(Number(input.leadDays), leadMin), leadMax);
  const intervalClamped = Math.min(
    Math.max(interval || 0, intervalMin),
    intervalMax,
  );

  const values: Record<string, number> = {
    lead_days: lead,
    is_repeating: intervalClamped > 0 ? 1 : 0,
    repeat_interval_days: intervalClamped,
  };

  const contributions: ShiftRiskDriver[] = [];
  let z = MODEL.intercept;

  for (const feature of MODEL.numeric) {
    const standardized = (values[feature.name] - feature.mean) / feature.scale;
    const part = standardized * feature.coefficient;
    z += part;
    contributions.push({
      feature: feature.name,
      label: featureLabel(feature.name, values[feature.name]),
      logOdds: Number(part.toFixed(4)),
    });
  }

  const priorityCoef = MODEL.priority[level];
  z += priorityCoef;
  contributions.push({
    feature: `priority=${level}`,
    label: `priority ${level}`,
    logOdds: Number(priorityCoef.toFixed(4)),
  });

  const probability = sigmoid(z);
  const band = bandFor(probability);

  contributions.sort((a, b) => Math.abs(b.logOdds) - Math.abs(a.logOdds));

  return {
    probability: Number(probability.toFixed(4)),
    percent: Number((probability * 100).toFixed(1)),
    band: band.label,
    bandDescription: band.description,
    willShift: probability >= MODEL.threshold,
    threshold: MODEL.threshold,
    baseRate: MODEL.baseRate,
    clamped:
      lead !== Number(input.leadDays) ||
      intervalClamped !== (interval || 0),
    topDrivers: contributions.slice(0, 4),
  };
}

/**
 * Convenience wrapper for the new-task form: derives `lead_days` from the
 * chosen date and returns null when the task has no date to shift.
 */
export function scoreDraftShiftRisk(
  draft: {
    deadline: string | null;
    priority: TaskPriority;
    repeat: TaskRepeat | null;
  },
  now: number = Date.now(),
): { leadDays: number | null; risk: ShiftRisk | null } {
  const leadDays = leadDaysUntil(draft.deadline, now);
  if (leadDays === null) return { leadDays: null, risk: null };
  return {
    leadDays,
    risk: scoreShiftRisk({
      leadDays,
      priority: draft.priority,
      repeat: draft.repeat,
    }),
  };
}

/** Rebuilds a forecast for a probability adjusted by what Tally has learned. */
export function shiftRiskWithProbability(
  risk: ShiftRisk,
  probability: number,
): ShiftRisk {
  const bounded = Math.min(0.999, Math.max(0.001, probability));
  const band = bandFor(bounded);
  return {
    ...risk,
    probability: Number(bounded.toFixed(4)),
    percent: Number((bounded * 100).toFixed(1)),
    band: band.label,
    bandDescription: band.description,
    willShift: bounded >= risk.threshold,
  };
}

/** Simple, everyday wording for the forecast, shared by the form and banner. */
export type ShiftTone = "calm" | "watch" | "warn";

export interface PlainShiftVerdict {
  headline: string;
  /** "Chance you finish on time: about 74%." */
  chance: string;
  /** A direct sentence saying what that chance means for this date. */
  meaning: string;
  /** "If it moves, it usually moves about 6 days later." */
  shift: string | null;
  /** Typical days a date moves when it moves; null outside the known range. */
  shiftDays: number | null;
  tone: ShiftTone;
}

/**
 * Typical number of days a date moves when it does move, for a task with this
 * lead time. Taken from the same 5,000-task history the model learned from:
 * short lead times move by a couple of days, long ones by a week or more. That
 * history only covers 3–21 day lead times, so dates further out stay unknown.
 */
export function typicalShiftDays(leadDays: number | null): number | null {
  if (leadDays === null || leadDays > 21) return null;
  const lead = Math.max(3, leadDays);
  if (lead <= 5) return 2;
  if (lead <= 8) return 3;
  if (lead <= 11) return 5;
  if (lead <= 14) return 6;
  if (lead <= 17) return 7;
  return 9;
}

/** The date a task tends to land on when it moves. */
export function realisticFinishDate(
  deadline: string | null,
  shiftDays: number | null,
): Date | null {
  if (!deadline || shiftDays === null) return null;
  const date = new Date(deadline);
  if (Number.isNaN(date.getTime())) return null;
  date.setDate(date.getDate() + shiftDays);
  return date;
}

/**
 * Plain, direct wording for the forecast. It says whether the date is likely to
 * hold, gives the chance of finishing on time, explains what that means in
 * practice, and (when a move is expected) how far dates like this usually move.
 */
export function plainShiftVerdict(
  risk: ShiftRisk,
  leadDays: number | null,
  shiftDaysOverride?: number | null,
): PlainShiftVerdict {
  const tone: ShiftTone = risk.willShift
    ? "warn"
    : risk.band === "moderate"
      ? "watch"
      : "calm";

  const onTime = Math.max(0, Math.min(100, Math.round(100 - risk.percent)));

  let headline: string;
  if (risk.band === "low") {
    headline = "You’ll likely finish this on time.";
  } else if (risk.band === "moderate") {
    headline = risk.willShift
      ? "You may not finish this by the date you picked."
      : "You’ll probably finish this on time.";
  } else if (risk.band === "high") {
    headline = "You may need more time than this date allows.";
  } else {
    headline = "You likely won’t finish this by the date you picked.";
  }

  const chance = `Chance you finish on time: about ${onTime}%.`;

  let meaning: string;
  if (leadDays === null) {
    meaning = "Add a date to see how likely this is.";
  } else {
    const due = leadDays === 1 ? "tomorrow" : `in ${leadDays} days`;
    if (risk.willShift) {
      meaning =
        leadDays > 21
          ? "That’s further ahead than the history covers, so treat this as a rough guide."
          : leadDays <= 7
            ? `It’s due ${due}, so even a small delay pushes the date back.`
            : `It’s due ${due}, and dates that far out often get pushed back.`;
    } else {
      meaning =
        leadDays <= 7
          ? `It’s due ${due}, which leaves little room for delay.`
          : `It’s due ${due}, which is usually enough time.`;
    }
  }

  const shiftDays = risk.willShift
    ? shiftDaysOverride === undefined
      ? typicalShiftDays(leadDays)
      : shiftDaysOverride
    : null;
  const shift =
    shiftDays === null
      ? null
      : `If it moves, it usually moves about ${shiftDays} day${
          shiftDays === 1 ? "" : "s"
        } later.`;

  return { headline, chance, meaning, shift, shiftDays, tone };
}

/** A short, human sentence for UI. */
export function describeShiftRisk(
  risk: ShiftRisk,
  leadDays: number | null = null,
): string {
  return plainShiftVerdict(risk, leadDays).headline;
}
