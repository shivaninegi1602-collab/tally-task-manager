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

/** Simple, everyday wording for the forecast, shared by the form and banner. */
export type ShiftTone = "calm" | "watch" | "warn";

export interface PlainShiftVerdict {
  headline: string;
  reason: string;
  tone: ShiftTone;
}

/**
 * Turn the model output into a sentence anyone can read at a glance. The exact
 * probability is deliberately left out; it lives behind "Why this?".
 */
export function plainShiftVerdict(
  risk: ShiftRisk,
  leadDays: number | null,
): PlainShiftVerdict {
  const tone: ShiftTone = risk.willShift
    ? "warn"
    : risk.band === "moderate"
      ? "watch"
      : "calm";

  let headline: string;
  if (risk.band === "low") {
    headline = "You’ll likely stick to this date.";
  } else if (risk.band === "moderate") {
    headline = risk.willShift
      ? "This date might need to move."
      : "This date should hold.";
  } else if (risk.band === "high") {
    headline = "There’s a good chance you’ll move this date.";
  } else {
    headline = "You’ll probably move this date.";
  }

  let reason: string;
  if (leadDays === null) {
    reason = "Add a date to see how likely it is to move.";
  } else if (leadDays <= 3) {
    reason = "It’s due in a few days, so it’s easy to stay on top of.";
  } else if (leadDays <= 7) {
    reason = "It’s due this week, which keeps it fresh in mind.";
  } else if (leadDays <= 14) {
    reason = "It’s about two weeks away.";
  } else {
    reason =
      "It’s a long way off — and far-off dates are the ones people move most.";
  }

  return { headline, reason, tone };
}

/** A short, human sentence for UI. */
export function describeShiftRisk(
  risk: ShiftRisk,
  leadDays: number | null = null,
): string {
  const plain = plainShiftVerdict(risk, leadDays);
  return `${plain.headline} ${plain.reason}`;
}
