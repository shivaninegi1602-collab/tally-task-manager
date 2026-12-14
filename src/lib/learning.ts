import type {
  HistoryEntry,
  Task,
  TaskCategory,
  TaskPriority,
  TaskRepeat,
  TaskTiming,
} from "./storage";
import {
  shiftRiskWithProbability,
  typicalShiftDays,
  type ShiftRisk,
} from "./shiftRisk.ts";

/**
 * Privacy-first learning for the reschedule forecast.
 *
 * The app records what happened to a task (finished on time, missed, or moved
 * to another date). This module turns those outcomes into small counters — no
 * titles, notes, or dates leave the account. Personal counters sharpen one
 * person's forecast; counters from consenting accounts are added together into
 * a shared pattern, never into content anybody can read.
 */

export interface LearningBucket {
  /** Dated outcomes seen in this group. */
  n: number;
  /** Outcomes that finished by the chosen date. */
  onTime: number;
  /** Outcomes whose date had been moved at least once. */
  movedN: number;
  /** How many tasks have an observed later move. */
  shiftSamples: number;
  /** Total calendar days those tasks moved later. */
  shiftDays: number;
}

export interface LearningProfile {
  version: 1;
  total: number;
  completed: number;
  missed: number;
  onTime: number;
  lateN: number;
  lateDays: number;
  movedN: number;
  shiftSamples: number;
  shiftDays: number;
  byLead: Record<string, LearningBucket>;
  byPriority: Record<string, LearningBucket>;
  byCategory: Record<string, LearningBucket>;
  byRepeat: Record<string, LearningBucket>;
  byTiming: Record<string, LearningBucket>;
  byWeekday: Record<string, LearningBucket>;
  /** Private topic counters, derived from title words. Never shared. */
  byTopic: Record<string, LearningBucket>;
  /** Private shape-of-the-writing counters. Never shared. */
  byText: Record<string, LearningBucket>;
  updatedAt: number;
}

export interface LearningSample {
  createdAt: number | null;
  completedAt: number;
  deadline: string | null;
  originalDeadline: string | null;
  timing: TaskTiming;
  repeat: TaskRepeat | null;
  priority: TaskPriority;
  category: TaskCategory;
  outcome: "completed" | "missed";
  shiftDays: number;
  shiftCount: number;
  text: string;
  description: string;
  noteCount: number;
}

export interface LearningBucketSummary {
  key: string;
  samples: number;
  onTimeRate: number | null;
  typicalShiftDays: number | null;
  movedShare: number | null;
}

export interface LearningSummary {
  samples: number;
  completed: number;
  missed: number;
  onTimeRate: number | null;
  typicalShiftDays: number | null;
  movedShare: number | null;
  byLead: LearningBucketSummary[];
  byPriority: LearningBucketSummary[];
  byCategory: LearningBucketSummary[];
  updatedAt: number;
}

export type ForecastSuggestion =
  | {
      kind: "date";
      label: string;
      detail: string;
      deadline: string;
    }
  | {
      kind: "priority";
      label: string;
      detail: string;
      priority: TaskPriority;
    };

export interface ForecastContext {
  leadDays: number | null;
  deadline: string | null;
  priority: TaskPriority;
  category: TaskCategory;
  repeat: TaskRepeat | null;
  timing: TaskTiming;
  text: string;
  description: string;
  now?: number;
}

export interface PersonalizedForecast {
  risk: ShiftRisk;
  /** Learned number of days a date like this moves, when it moves. */
  shiftDays: number | null;
  suggestions: ForecastSuggestion[];
  usesPersonal: boolean;
  usesShared: boolean;
  personalSamples: number;
}

export const MIN_SHARED_CONTRIBUTORS = 3;
export const MIN_SHARED_SAMPLES = 20;

const DAY_MS = 86_400_000;
const MAX_PROFILE_DAYS = 3650;

const TOPIC_STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "this",
  "that",
  "task",
  "todo",
  "to",
  "do",
  "a",
  "an",
  "of",
  "on",
  "in",
  "at",
  "my",
  "our",
  "new",
  "plan",
  "review",
  "call",
  "make",
  "get",
  "send",
  "check",
  "finish",
  "complete",
]);

/** Lead-time groups learned by the forecast, in days. */
export function leadBucket(leadDays: number | null): string {
  if (leadDays === null || !Number.isFinite(leadDays)) return "unknown";
  const days = Math.max(0, Math.round(leadDays));
  if (days <= 2) return "0-2";
  if (days <= 5) return "3-5";
  if (days <= 8) return "6-8";
  if (days <= 11) return "9-11";
  if (days <= 14) return "12-14";
  if (days <= 17) return "15-17";
  if (days <= 21) return "18-21";
  return "22+";
}

export const LEAD_BUCKET_ORDER: readonly string[] = [
  "0-2",
  "3-5",
  "6-8",
  "9-11",
  "12-14",
  "15-17",
  "18-21",
  "22+",
];

function emptyBucket(): LearningBucket {
  return { n: 0, onTime: 0, movedN: 0, shiftSamples: 0, shiftDays: 0 };
}

export function emptyLearningProfile(): LearningProfile {
  return {
    version: 1,
    total: 0,
    completed: 0,
    missed: 0,
    onTime: 0,
    lateN: 0,
    lateDays: 0,
    movedN: 0,
    shiftSamples: 0,
    shiftDays: 0,
    byLead: {},
    byPriority: {},
    byCategory: {},
    byRepeat: {},
    byTiming: {},
    byWeekday: {},
    byTopic: {},
    byText: {},
    updatedAt: 0,
  };
}

function parseTime(value: string | null): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

function startOfDay(time: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function calendarDays(from: number, to: number): number {
  return Math.round((startOfDay(to) - startOfDay(from)) / DAY_MS);
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}

function formatTaskTime(date: Date): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Adds whole days to a stored task time, keeping its clock time. */
export function addLearnedDays(
  deadline: string | null,
  days: number,
): string | null {
  if (!deadline || !Number.isFinite(days)) return null;
  const date = new Date(deadline);
  if (Number.isNaN(date.getTime())) return null;
  date.setDate(date.getDate() + Math.round(days));
  return formatTaskTime(date);
}

function priorityKey(priority: TaskPriority): string {
  return priority ?? "none";
}

function repeatKey(repeat: TaskRepeat | null): string {
  return repeat ? "repeating" : "one-off";
}

function categoryKey(category: TaskCategory): string {
  return category ? category.toLowerCase() : "none";
}

function weekdayKey(deadline: string | null): string | null {
  const time = parseTime(deadline);
  if (time === null) return null;
  return String(new Date(time).getDay());
}

function textBuckets(sample: LearningSample): string[] {
  const titleLength = sample.text.trim().length;
  const keys = [
    titleLength <= 20
      ? "title:short"
      : titleLength <= 50
        ? "title:medium"
        : "title:long",
    sample.description.trim() ? "details:yes" : "details:no",
    sample.noteCount > 0 ? "notes:yes" : "notes:no",
  ];
  return keys;
}

/** A private topic key from the title, e.g. "invoice" or "other". */
export function topicKey(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !TOPIC_STOP_WORDS.has(word));
  return words[0] ?? "other";
}

function addBucket(
  buckets: Record<string, LearningBucket>,
  key: string,
  sample: LearningSample,
  onTime: boolean,
): void {
  const bucket = buckets[key] ?? emptyBucket();
  bucket.n += 1;
  if (onTime) bucket.onTime += 1;
  if (sample.shiftCount > 0) {
    bucket.movedN += 1;
    if (sample.shiftDays > 0) {
      bucket.shiftSamples += 1;
      bucket.shiftDays += Math.min(MAX_PROFILE_DAYS, sample.shiftDays);
    }
  }
  buckets[key] = bucket;
}

function addShiftOnlyBucket(
  buckets: Record<string, LearningBucket>,
  key: string,
  sample: LearningSample,
): void {
  if (sample.shiftDays <= 0) return;
  const bucket = buckets[key] ?? emptyBucket();
  bucket.shiftSamples += 1;
  bucket.shiftDays += Math.min(MAX_PROFILE_DAYS, sample.shiftDays);
  buckets[key] = bucket;
}

function addOutcome(profile: LearningProfile, sample: LearningSample): void {
  const deadlineTime = parseTime(sample.deadline);
  if (deadlineTime === null) return;

  const completedTime =
    sample.outcome === "completed" ? sample.completedAt : null;
  const onTime =
    completedTime !== null && completedTime <= deadlineTime;
  const lateDays =
    completedTime !== null && completedTime > deadlineTime
      ? Math.max(0, calendarDays(deadlineTime, completedTime))
      : 0;
  const leadDays =
    sample.createdAt !== null
      ? Math.max(1, Math.ceil((deadlineTime - sample.createdAt) / DAY_MS))
      : null;

  profile.total += 1;
  if (sample.outcome === "completed") profile.completed += 1;
  else profile.missed += 1;
  if (onTime) profile.onTime += 1;
  if (lateDays > 0) {
    profile.lateN += 1;
    profile.lateDays += lateDays;
  }
  if (sample.shiftCount > 0) {
    profile.movedN += 1;
    if (sample.shiftDays > 0) {
      profile.shiftSamples += 1;
      profile.shiftDays += Math.min(MAX_PROFILE_DAYS, sample.shiftDays);
    }
  }

  if (leadDays !== null) {
    addBucket(profile.byLead, leadBucket(leadDays), sample, onTime);
  }
  addBucket(
    profile.byPriority,
    priorityKey(sample.priority),
    sample,
    onTime,
  );
  addBucket(
    profile.byCategory,
    categoryKey(sample.category),
    sample,
    onTime,
  );
  addBucket(
    profile.byRepeat,
    repeatKey(sample.repeat),
    sample,
    onTime,
  );
  addBucket(profile.byTiming, sample.timing, sample, onTime);

  const weekday = weekdayKey(sample.deadline);
  if (weekday !== null) {
    addBucket(profile.byWeekday, weekday, sample, onTime);
  }

  addBucket(profile.byTopic, topicKey(sample.text), sample, onTime);
  for (const key of textBuckets(sample)) {
    addBucket(profile.byText, key, sample, onTime);
  }
}

function addActiveShift(profile: LearningProfile, sample: LearningSample): void {
  if (sample.shiftDays <= 0) return;
  const deadlineTime = parseTime(sample.deadline);
  if (deadlineTime === null) return;
  const leadDays =
    sample.createdAt !== null
      ? Math.max(1, Math.ceil((deadlineTime - sample.createdAt) / DAY_MS))
      : null;

  profile.shiftSamples += 1;
  profile.shiftDays += Math.min(MAX_PROFILE_DAYS, sample.shiftDays);
  if (leadDays !== null) {
    addShiftOnlyBucket(profile.byLead, leadBucket(leadDays), sample);
  }
  addShiftOnlyBucket(
    profile.byPriority,
    priorityKey(sample.priority),
    sample,
  );
  addShiftOnlyBucket(
    profile.byCategory,
    categoryKey(sample.category),
    sample,
  );
  addShiftOnlyBucket(profile.byRepeat, repeatKey(sample.repeat), sample);
  addShiftOnlyBucket(profile.byTiming, sample.timing, sample);
  const weekday = weekdayKey(sample.deadline);
  if (weekday !== null) {
    addShiftOnlyBucket(profile.byWeekday, weekday, sample);
  }
}

export function sampleFromHistory(entry: HistoryEntry): LearningSample {
  return {
    createdAt: entry.createdAt,
    completedAt: entry.completedAt,
    deadline: entry.deadline,
    originalDeadline: entry.originalDeadline,
    timing: entry.timing,
    repeat: entry.repeat,
    priority: entry.priority,
    category: entry.category,
    outcome: entry.outcome,
    shiftDays: entry.shiftDays,
    shiftCount: entry.shiftCount,
    text: entry.text,
    description: entry.description,
    noteCount: entry.activity.filter((activity) => activity.type === "note")
      .length,
  };
}

export function sampleFromTask(task: Task): LearningSample {
  return {
    createdAt: task.createdAt,
    completedAt: task.completedAt ?? Date.now(),
    deadline: task.deadline,
    originalDeadline: task.originalDeadline,
    timing: task.timing,
    repeat: task.repeat,
    priority: task.priority,
    category: task.category,
    outcome: task.completed ? "completed" : "missed",
    shiftDays: task.shiftDays,
    shiftCount: task.shiftCount,
    text: task.text,
    description: task.description,
    noteCount: task.progressNotes.length,
  };
}

/**
 * Builds a person's private learning profile. Finished and missed tasks teach
 * the on-time patterns; un-finished tasks with a moved date teach how far the
 * date tends to move.
 */
export function buildLearningProfile(
  tasks: readonly Task[],
  history: readonly HistoryEntry[],
): LearningProfile {
  const profile = emptyLearningProfile();

  for (const entry of history) {
    addOutcome(profile, sampleFromHistory(entry));
  }

  for (const task of tasks) {
    if (task.completed || task.shiftCount === 0) continue;
    addActiveShift(profile, sampleFromTask(task));
  }

  profile.updatedAt = Date.now();
  return profile;
}

function mergeBucketMaps(
  target: Record<string, LearningBucket>,
  source: Record<string, LearningBucket>,
): void {
  for (const [key, bucket] of Object.entries(source)) {
    const current = target[key] ?? emptyBucket();
    current.n += bucket.n;
    current.onTime += bucket.onTime;
    current.movedN += bucket.movedN;
    current.shiftSamples += bucket.shiftSamples;
    current.shiftDays += bucket.shiftDays;
    target[key] = current;
  }
}

/** Adds two profiles, for combining the shared pattern across accounts. */
export function mergeLearningProfiles(
  a: LearningProfile,
  b: LearningProfile,
): LearningProfile {
  const merged = emptyLearningProfile();
  merged.total = a.total + b.total;
  merged.completed = a.completed + b.completed;
  merged.missed = a.missed + b.missed;
  merged.onTime = a.onTime + b.onTime;
  merged.lateN = a.lateN + b.lateN;
  merged.lateDays = a.lateDays + b.lateDays;
  merged.movedN = a.movedN + b.movedN;
  merged.shiftSamples = a.shiftSamples + b.shiftSamples;
  merged.shiftDays = a.shiftDays + b.shiftDays;
  merged.updatedAt = Math.max(a.updatedAt, b.updatedAt);

  mergeBucketMaps(merged.byLead, a.byLead);
  mergeBucketMaps(merged.byLead, b.byLead);
  mergeBucketMaps(merged.byPriority, a.byPriority);
  mergeBucketMaps(merged.byPriority, b.byPriority);
  mergeBucketMaps(merged.byCategory, a.byCategory);
  mergeBucketMaps(merged.byCategory, b.byCategory);
  mergeBucketMaps(merged.byRepeat, a.byRepeat);
  mergeBucketMaps(merged.byRepeat, b.byRepeat);
  mergeBucketMaps(merged.byTiming, a.byTiming);
  mergeBucketMaps(merged.byTiming, b.byTiming);
  mergeBucketMaps(merged.byWeekday, a.byWeekday);
  mergeBucketMaps(merged.byWeekday, b.byWeekday);
  mergeBucketMaps(merged.byTopic, a.byTopic);
  mergeBucketMaps(merged.byTopic, b.byTopic);
  mergeBucketMaps(merged.byText, a.byText);
  mergeBucketMaps(merged.byText, b.byText);

  return merged;
}

/**
 * Strips private topic and custom-category counters before a profile can be
 * used as the shared pattern other accounts learn from.
 */
export function sharedLearningProfile(
  profile: LearningProfile,
): LearningProfile {
  const shared = mergeLearningProfiles(emptyLearningProfile(), profile);
  shared.byCategory = {};
  shared.byTopic = {};
  shared.byText = {};
  return shared;
}

export function sharedLearningAvailable(
  profile: LearningProfile | null,
  contributors: number,
): profile is LearningProfile {
  return (
    profile !== null &&
    contributors >= MIN_SHARED_CONTRIBUTORS &&
    profile.total >= MIN_SHARED_SAMPLES
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : 0;
}

function readBucket(value: unknown): LearningBucket {
  if (!isRecord(value)) return emptyBucket();
  return {
    n: readCount(value.n),
    onTime: readCount(value.onTime),
    movedN: readCount(value.movedN),
    shiftSamples: readCount(value.shiftSamples),
    shiftDays: readCount(value.shiftDays),
  };
}

function readBucketMap(value: unknown): Record<string, LearningBucket> {
  if (!isRecord(value)) return {};
  const buckets: Record<string, LearningBucket> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!key || key.length > 80) continue;
    buckets[key] = readBucket(raw);
  }
  return buckets;
}

/** Validates a profile received from the server or an export file. */
export function parseLearningProfile(value: unknown): LearningProfile | null {
  if (!isRecord(value) || value.version !== 1) return null;
  return {
    version: 1,
    total: readCount(value.total),
    completed: readCount(value.completed),
    missed: readCount(value.missed),
    onTime: readCount(value.onTime),
    lateN: readCount(value.lateN),
    lateDays: readCount(value.lateDays),
    movedN: readCount(value.movedN),
    shiftSamples: readCount(value.shiftSamples),
    shiftDays: readCount(value.shiftDays),
    byLead: readBucketMap(value.byLead),
    byPriority: readBucketMap(value.byPriority),
    byCategory: readBucketMap(value.byCategory),
    byRepeat: readBucketMap(value.byRepeat),
    byTiming: readBucketMap(value.byTiming),
    byWeekday: readBucketMap(value.byWeekday),
    byTopic: readBucketMap(value.byTopic),
    byText: readBucketMap(value.byText),
    updatedAt: readCount(value.updatedAt),
  };
}

function rateBucket(bucket: LearningBucket | undefined): number | null {
  return bucket && bucket.n > 0 ? 1 - bucket.onTime / bucket.n : null;
}

function distanceBucket(bucket: LearningBucket | undefined): number | null {
  return bucket && bucket.shiftSamples > 0
    ? bucket.shiftDays / bucket.shiftSamples
    : null;
}

function summaryBucket(
  key: string,
  bucket: LearningBucket,
): LearningBucketSummary {
  return {
    key,
    samples: bucket.n,
    onTimeRate: rateBucket(bucket),
    typicalShiftDays: distanceBucket(bucket),
    movedShare: bucket.n > 0 ? bucket.movedN / bucket.n : null,
  };
}

export function summarizeLearning(
  profile: LearningProfile,
  includeCategories = true,
): LearningSummary {
  const byLead = LEAD_BUCKET_ORDER.filter((key) => profile.byLead[key]).map(
    (key) => summaryBucket(key, profile.byLead[key]),
  );
  const byPriority = Object.entries(profile.byPriority)
    .map(([key, bucket]) => summaryBucket(key, bucket))
    .sort((a, b) => b.samples - a.samples);
  const byCategory = includeCategories
    ? Object.entries(profile.byCategory)
        .map(([key, bucket]) => summaryBucket(key, bucket))
        .sort((a, b) => b.samples - a.samples)
        .slice(0, 5)
    : [];

  return {
    samples: profile.total,
    completed: profile.completed,
    missed: profile.missed,
    onTimeRate: profile.total > 0 ? profile.onTime / profile.total : null,
    typicalShiftDays:
      profile.shiftSamples > 0
        ? profile.shiftDays / profile.shiftSamples
        : null,
    movedShare: profile.total > 0 ? profile.movedN / profile.total : null,
    byLead,
    byPriority,
    byCategory,
    updatedAt: profile.updatedAt,
  };
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
const sigmoid = (value: number) => 1 / (1 + Math.exp(-value));
const logit = (value: number) =>
  Math.log(clamp(value, 0.001, 0.999) / (1 - clamp(value, 0.001, 0.999)));

interface RateReading {
  rate: number;
  samples: number;
}

function readRate(
  profile: LearningProfile | null,
  context: ForecastContext,
  minSamples: number,
): RateReading | null {
  if (!profile) return null;

  const lead =
    context.leadDays !== null
      ? profile.byLead[leadBucket(context.leadDays)]
      : undefined;
  const priority = profile.byPriority[priorityKey(context.priority)];
  const category = profile.byCategory[categoryKey(context.category)];

  for (const bucket of [lead, priority, category]) {
    const rate = rateBucket(bucket);
    if (bucket && bucket.n >= minSamples && rate !== null) {
      return { rate, samples: bucket.n };
    }
  }

  if (profile.total >= minSamples) {
    return {
      rate: 1 - profile.onTime / profile.total,
      samples: profile.total,
    };
  }

  return null;
}

function readDistance(
  profile: LearningProfile | null,
  context: ForecastContext,
  minSamples: number,
): RateReading | null {
  if (!profile) return null;

  const lead =
    context.leadDays !== null
      ? profile.byLead[leadBucket(context.leadDays)]
      : undefined;
  const priority = profile.byPriority[priorityKey(context.priority)];
  for (const bucket of [lead, priority]) {
    const distance = distanceBucket(bucket);
    if (bucket && bucket.shiftSamples >= minSamples && distance !== null) {
      return { rate: distance, samples: bucket.shiftSamples };
    }
  }

  if (profile.shiftSamples >= minSamples) {
    return {
      rate: profile.shiftDays / profile.shiftSamples,
      samples: profile.shiftSamples,
    };
  }

  return null;
}

function segmentAdjustment(
  bucket: LearningBucket | undefined,
  overallRate: number | null,
  maxWeight: number,
  minSamples: number,
): number {
  const rate = rateBucket(bucket);
  if (!bucket || !rate || bucket.n < minSamples || overallRate === null) {
    return 0;
  }
  const weight = Math.min(maxWeight, bucket.n / (bucket.n + 25));
  return (logit(rate) - logit(overallRate)) * weight;
}

function bestPrioritySuggestion(
  profile: LearningProfile | null,
  context: ForecastContext,
): ForecastSuggestion | null {
  if (!profile || context.priority === "high" || context.priority === "urgent") {
    return null;
  }

  const overallRate = profile.total > 0 ? 1 - profile.onTime / profile.total : null;
  const currentRate = rateBucket(profile.byPriority[priorityKey(context.priority)]);
  const baseline = currentRate ?? overallRate;
  if (baseline === null) return null;

  let best: { priority: TaskPriority; rate: number; samples: number } | null =
    null;
  for (const priority of ["high", "urgent"] as const) {
    const bucket = profile.byPriority[priority];
    const rate = rateBucket(bucket);
    if (!bucket || rate === null || bucket.n < 5) continue;
    if (rate < baseline + 0.12) continue;
    if (!best || rate > best.rate) {
      best = { priority, rate, samples: bucket.n };
    }
  }

  if (!best) return null;

  const label =
    best.priority === "urgent" ? "Set Urgent" : "Set High";
  const name = best.priority === "urgent" ? "Urgent" : "High";
  return {
    kind: "priority",
    label,
    detail: `${name} priority finishes on time more often for tasks like this.`,
    priority: best.priority,
  };
}

/**
 * Blends the fixed creation-time model with what this person and other
 * consenting people have experienced. With no learning data the original
 * forecast is returned unchanged.
 */
export function personalizeShiftRisk(
  baseRisk: ShiftRisk,
  context: ForecastContext,
  personal: LearningProfile | null,
  shared: LearningProfile | null,
): PersonalizedForecast {
  const personalRate = readRate(personal, context, 3);
  const sharedRate = readRate(shared, context, 10);

  let probability = baseRisk.probability;
  let usesPersonal = false;
  let usesShared = false;

  if (personalRate) {
    const prior = sharedRate?.rate ?? baseRisk.probability;
    const observedShifts = personalRate.rate * personalRate.samples;
    const strength = 6;
    const evidence =
      (observedShifts + strength * prior) / (personalRate.samples + strength);
    const weight = Math.min(
      0.65,
      personalRate.samples / (personalRate.samples + 10),
    );
    probability = sigmoid(
      logit(baseRisk.probability) * (1 - weight) + logit(evidence) * weight,
    );
    usesPersonal = true;
    usesShared = sharedRate !== null;
  } else if (sharedRate) {
    const weight = Math.min(
      0.35,
      sharedRate.samples / (sharedRate.samples + 40),
    );
    probability = sigmoid(
      logit(baseRisk.probability) * (1 - weight) +
        logit(sharedRate.rate) * weight,
    );
    usesShared = true;
  }

  if (personal && personal.total >= 3) {
    const overallRate = 1 - personal.onTime / personal.total;
    let z = logit(probability);
    z += segmentAdjustment(
      personal.byPriority[priorityKey(context.priority)],
      overallRate,
      0.5,
      5,
    );
    z += segmentAdjustment(
      personal.byTopic[topicKey(context.text)],
      overallRate,
      0.35,
      5,
    );
    z += segmentAdjustment(
      personal.byText[
        context.description.trim() ? "details:yes" : "details:no"
      ],
      overallRate,
      0.2,
      5,
    );
    probability = sigmoid(clamp(z, -4, 4));
    usesPersonal = true;
  }

  const risk = shiftRiskWithProbability(baseRisk, probability);

  const personalDistance = readDistance(personal, context, 2);
  const sharedDistance = readDistance(shared, context, 5);
  const staticDistance = typicalShiftDays(context.leadDays);
  let shiftDays: number | null = null;

  if (personalDistance) {
    const prior = sharedDistance?.rate ?? staticDistance;
    shiftDays =
      prior === null
        ? personalDistance.rate
        : (personalDistance.rate * personalDistance.samples +
            prior * 3) /
          (personalDistance.samples + 3);
  } else if (sharedDistance) {
    shiftDays =
      staticDistance === null
        ? sharedDistance.rate
        : (sharedDistance.rate * sharedDistance.samples +
            staticDistance * 3) /
          (sharedDistance.samples + 3);
  }

  if (shiftDays !== null) {
    shiftDays = Math.round(clamp(shiftDays, 1, 60));
  }

  const suggestions: ForecastSuggestion[] = [];
  if (risk.willShift && shiftDays !== null) {
    const suggested = addLearnedDays(context.deadline, shiftDays);
    if (suggested) {
      suggestions.push({
        kind: "date",
        label: "Use this date",
        detail: "A later date is more realistic for this task.",
        deadline: suggested,
      });
    }
  }

  const priority = bestPrioritySuggestion(personal, context);
  if (priority) suggestions.push(priority);

  return {
    risk,
    shiftDays,
    suggestions: suggestions.slice(0, 2),
    usesPersonal,
    usesShared,
    personalSamples: personal?.total ?? 0,
  };
}
