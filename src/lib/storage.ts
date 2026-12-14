export interface ProgressNote {
  id: string;
  progress: number;
  note: string;
  createdAt: number;
  /** Who wrote the note, for tasks in a shared list. */
  userId: string | null;
  username: string | null;
}

export type ActivityType =
  | "created"
  | "progress"
  | "note"
  | "assigned"
  | "edited"
  | "completed"
  | "reopened"
  | "missed"
  | "recurred";

/** One step in a task's life, used to show progress over time. */
export interface TaskActivity {
  id: string;
  type: ActivityType;
  progress: number;
  message: string;
  createdAt: number;
  userId: string | null;
  username: string | null;
}

export type Priority = "low" | "medium" | "high" | "urgent";
export type TaskPriority = Priority | null;
/**
 * A starting set of everyday work and life areas. People can add their own on
 * top of these, and a task can also be left uncategorized.
 */
export const DEFAULT_CATEGORIES = [
  "Admin & Email",
  "Meetings",
  "Deep Work",
  "Clients",
  "Money & Bills",
  "Learning",
  "Hiring & People",
  "Sales & Marketing",
  "Home & Chores",
  "Errands & Shopping",
  "Health",
  "Family & Kids",
  "Friends & Social",
  "Travel",
  "Appointments",
  "Hobbies",
] as const;
export type Category = string;
export type TaskCategory = Category | null;
export const MAX_CATEGORY_LENGTH = 40;
export const MAX_CUSTOM_CATEGORIES = 60;
/**
 * How a task's date and time should be read. A deadline is the latest moment
 * to finish something; a scheduled task is meant to be done at that moment,
 * not before it.
 */
export type TaskTiming = "deadline" | "scheduled";
/**
 * A repeating task comes back on a fixed calendar interval. The next
 * occurrence starts when the current one's next time arrives; whichever is
 * still open then moves to history as missed.
 */
export type RepeatUnit = "day" | "week" | "month";
export interface TaskRepeat {
  /** Interval length, at least 1. */
  every: number;
  unit: RepeatUnit;
}
/** Whether a history entry was finished or passed by without being done. */
export type HistoryOutcome = "completed" | "missed";
export type SharedTaskStatus = "pending" | "active" | "declined";
export type SharedEditScope = "mine" | "both";
export type SharedDeleteScope = "mine" | "all";

/** One person's independent copy of a personal shared task. */
export interface SharedTaskPerson {
  id: string;
  username: string;
  email: string | null;
  accepted: boolean;
  declined: boolean;
  completed: boolean;
  completedAt: number | null;
}

export interface SharedTaskInfo {
  /** This viewer's own server request id, used for sync endpoints. */
  requestId: string | null;
  /** Every request record in the share group, one per recipient. */
  requestIds: string[];
  ownerId: string;
  ownerName: string;
  role: "owner" | "recipient";
  status: SharedTaskStatus;
  people: SharedTaskPerson[];
}

export interface Task {
  id: string;
  text: string;
  description: string;
  /**
   * Local date and time in `YYYY-MM-DDTHH:mm` form. Interpreted as the latest
   * finishing moment when `timing` is `deadline`, or the moment to do the task
   * when `timing` is `scheduled`.
   */
  deadline: string | null;
  /** Whether the time above is a deadline or a scheduled "do at" moment. */
  timing: TaskTiming;
  /** Repeating interval, or null for a one-off task. */
  repeat: TaskRepeat | null;
  priority: TaskPriority;
  /** Work area from the todo-analysis dataset, or null when uncategorized. */
  category: TaskCategory;
  /**
   * The date this task was first given. Kept so later date moves can be
   * measured against it when learning how far dates usually slip.
   */
  originalDeadline: string | null;
  /** Total calendar days the date has been moved later. */
  shiftDays: number;
  /** How many times the date has been moved, earlier or later. */
  shiftCount: number;
  progress: number;
  progressNotes: ProgressNote[];
  /** Chronological log of every change made to this task. */
  activity: TaskActivity[];
  completed: boolean;
  createdAt: number;
  completedAt: number | null;
  /** Who added the task, for tasks in a shared list. */
  createdBy: string | null;
  createdByName: string | null;
  /** Member this task is assigned to, for tasks in a shared list. */
  assignedTo: string | null;
  assignedToName: string | null;
  /** Present only for personal tasks shared one-to-one with another account. */
  shared?: SharedTaskInfo | null;
}

export interface TaskDraft {
  text: string;
  description: string;
  deadline: string | null;
  timing: TaskTiming;
  repeat: TaskRepeat | null;
  priority: TaskPriority;
  category: TaskCategory;
}

export interface HistoryEntry {
  id: string;
  taskId: string | null;
  text: string;
  /** Full task snapshot taken when the task was completed. */
  description: string;
  /** Deadline or scheduled-time snapshot taken when the task was completed. */
  deadline: string | null;
  /** The date the task was originally given, before any moves. */
  originalDeadline: string | null;
  /** Total calendar days the date moved later before this outcome. */
  shiftDays: number;
  /** How many times the date moved before this outcome. */
  shiftCount: number;
  /** When the task was created, used to learn lead-time patterns. */
  createdAt: number | null;
  /** Whether that snapshot was a deadline or a scheduled time. */
  timing: TaskTiming;
  /** Repeating interval snapshot, when the task repeats. */
  repeat: TaskRepeat | null;
  /** Whether this entry was completed or missed. */
  outcome: HistoryOutcome;
  /** Priority snapshot taken when the task was completed. */
  priority: TaskPriority;
  /** Category snapshot taken when the task was completed. */
  category: TaskCategory;
  progress: number;
  activity: TaskActivity[];
  completedAt: number;
  /** Who completed the task, for tasks in a shared list. */
  userId: string | null;
  username: string | null;
  createdBy: string | null;
  createdByName: string | null;
  assignedTo: string | null;
  assignedToName: string | null;
  shared?: SharedTaskInfo | null;
}

export type Filter = "all" | "active" | "completed" | "overdue";

export interface TallyData {
  tasks: Task[];
  history: HistoryEntry[];
  /** Custom category names this list has added, on top of the defaults. */
  categories?: string[];
}

export const MAX_HISTORY = 1000;
export const MAX_PROGRESS_NOTES = 200;
export const MAX_ACTIVITY = 300;

/** Tasks start without a priority; it can be added or changed later. */
export const DEFAULT_PRIORITY: TaskPriority = null;
export const NO_PRIORITY_LABEL = "No priority";
/** Tasks start without a category; it can be chosen from the category list. */
export const DEFAULT_CATEGORY: TaskCategory = null;
export const NO_CATEGORY_LABEL = "No category";
export const REPEAT_UNITS: readonly RepeatUnit[] = ["day", "week", "month"];
export const REPEAT_UNIT_LABELS: Record<RepeatUnit, string> = {
  day: "days",
  week: "weeks",
  month: "months",
};
export const MIN_REPEAT_EVERY = 1;
export const MAX_REPEAT_EVERY = 99;
export const PRIORITIES: readonly Priority[] = [
  "low",
  "medium",
  "high",
  "urgent",
];
export const PRIORITY_LABELS: Record<Priority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

const PRIORITY_SET: ReadonlySet<string> = new Set(PRIORITIES);
const DEFAULT_CATEGORY_BY_NORMALIZED: ReadonlyMap<string, string> = new Map(
  DEFAULT_CATEGORIES.map((category) => [category.toLowerCase(), category]),
);
const ACTIVITY_TYPES: ReadonlySet<ActivityType> = new Set([
  "created",
  "progress",
  "note",
  "assigned",
  "edited",
  "completed",
  "reopened",
  "missed",
  "recurred",
]);

/** Old browser-storage keys, read once so existing data is not lost. */
const LEGACY_TASK_STORAGE_KEY = "tally.tasks.v1";
const LEGACY_HISTORY_STORAGE_KEY = "tally.history.v1";

const historyDateFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

const historyTimeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Missing or unrecognized values mean the task has no priority set. */
export function parsePriority(value: unknown): TaskPriority {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return PRIORITY_SET.has(normalized) ? (normalized as Priority) : null;
}

/** Clean a category name, keeping custom names but tidying their spelling. */
export function normalizeCategoryName(value: unknown): TaskCategory {
  if (typeof value !== "string") return null;
  const collapsed = value
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, MAX_CATEGORY_LENGTH);
  if (!collapsed) return null;
  return (
    DEFAULT_CATEGORY_BY_NORMALIZED.get(collapsed.toLowerCase()) ?? collapsed
  );
}

/** Missing or unrecognized values mean the task has no category set. */
export function parseCategory(value: unknown): TaskCategory {
  return normalizeCategoryName(value);
}

/** One list of category choices: the built-in set first, then custom names. */
export function mergeCategories(
  custom: readonly unknown[],
  extra: readonly unknown[] = [],
): string[] {
  const seen = new Set<string>();
  const list: string[] = [];

  for (const raw of [...DEFAULT_CATEGORIES, ...custom, ...extra]) {
    const name = normalizeCategoryName(raw);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(name);
  }

  return list;
}

/** Parse the saved custom-category list, dropping bad or duplicate entries. */
export function parseCategories(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  const list: string[] = [];

  for (const raw of value) {
    const name = normalizeCategoryName(raw);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(name);
    if (list.length >= MAX_CUSTOM_CATEGORIES) break;
  }

  return list;
}

/** Older saves only had deadlines, so anything else falls back to `deadline`. */
export const DEFAULT_TIMING: TaskTiming = "deadline";

export function parseTiming(value: unknown): TaskTiming {
  return value === "scheduled" ? "scheduled" : DEFAULT_TIMING;
}

/** Missing or malformed data means the task does not repeat. */
export function parseRepeat(value: unknown): TaskRepeat | null {
  if (!isRecord(value)) return null;

  const rawEvery = finiteNumber(value.every);
  if (rawEvery === null) return null;

  const every = Math.round(rawEvery);
  if (every < MIN_REPEAT_EVERY) return null;

  const unit =
    value.unit === "day" || value.unit === "week" || value.unit === "month"
      ? value.unit
      : null;
  if (!unit) return null;

  return { every: Math.min(MAX_REPEAT_EVERY, every), unit };
}

/** Mirrors the repeat rule in human words, such as `Every 7 days`. */
export function describeRepeat(repeat: TaskRepeat | null): string {
  if (!repeat) return "";
  const unit = REPEAT_UNIT_LABELS[repeat.unit];
  return repeat.every === 1
    ? `Every ${unit.slice(0, -1)}`
    : `Every ${repeat.every} ${unit}`;
}

export function createId(): string {
  const cryptoObject =
    typeof globalThis !== "undefined" && globalThis.crypto
      ? globalThis.crypto
      : typeof window !== "undefined"
        ? window.crypto
        : null;
  if (cryptoObject && typeof cryptoObject.randomUUID === "function") {
    return cryptoObject.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function clampProgress(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

function defaultActivityMessage(type: ActivityType, progress: number): string {
  switch (type) {
    case "created":
      return "Task created";
    case "assigned":
      return "Assignment updated";
    case "edited":
      return "Task details updated";
    case "completed":
      return "Completed the task";
    case "reopened":
      return "Reopened the task";
    case "missed":
      return "Missed this occurrence";
    case "recurred":
      return "Next occurrence started";
    case "note":
      return `Progress note at ${progress}%`;
    default:
      return `Progress updated to ${progress}%`;
  }
}

export function parseActivity(value: unknown): TaskActivity[] {
  if (!Array.isArray(value)) return [];

  const entries: TaskActivity[] = [];

  for (const item of value) {
    if (!isRecord(item)) continue;

    const type =
      typeof item.type === "string" &&
      ACTIVITY_TYPES.has(item.type as ActivityType)
        ? (item.type as ActivityType)
        : "progress";
    const createdAt = finiteNumber(item.createdAt);
    if (createdAt === null) continue;

    const progress = clampProgress(finiteNumber(item.progress) ?? 0);
    const rawMessage =
      typeof item.message === "string" ? item.message.trim() : "";
    const message = (rawMessage || defaultActivityMessage(type, progress)).slice(
      0,
      500,
    );

    entries.push({
      id:
        typeof item.id === "string" && item.id ? item.id : createId(),
      type,
      progress,
      message,
      createdAt,
      userId:
        typeof item.userId === "string" && item.userId ? item.userId : null,
      username:
        typeof item.username === "string" && item.username
          ? item.username.trim().slice(0, 24)
          : null,
    });
  }

  return entries
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(-MAX_ACTIVITY);
}

export function createActivity(input: {
  type: ActivityType;
  progress: number;
  message: string;
  createdAt?: number;
  userId?: string | null;
  username?: string | null;
}): TaskActivity {
  const progress = clampProgress(input.progress);
  const message = input.message.trim().slice(0, 500);

  return {
    id: createId(),
    type: input.type,
    progress,
    message: message || defaultActivityMessage(input.type, progress),
    createdAt: input.createdAt ?? Date.now(),
    userId: input.userId ?? null,
    username: input.username ?? null,
  };
}

export function appendActivity(
  activity: TaskActivity[],
  entry: TaskActivity,
): TaskActivity[] {
  return [...activity, entry].slice(-MAX_ACTIVITY);
}

function parseSharedPerson(value: unknown): SharedTaskPerson | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id) return null;

  return {
    id: value.id,
    username:
      typeof value.username === "string"
        ? value.username.trim().slice(0, 24)
        : "unknown",
    email: typeof value.email === "string" && value.email ? value.email : null,
    accepted: value.accepted === true,
    declined: value.declined === true,
    completed: value.completed === true,
    completedAt: finiteNumber(value.completedAt),
  };
}

export function parseSharedInfo(value: unknown): SharedTaskInfo | null {
  if (
    !isRecord(value) ||
    typeof value.ownerId !== "string" ||
    typeof value.ownerName !== "string" ||
    (value.role !== "owner" && value.role !== "recipient")
  ) {
    return null;
  }

  const status: SharedTaskStatus =
    value.status === "pending" || value.status === "declined"
      ? value.status
      : "active";
  const people = Array.isArray(value.people)
    ? value.people
        .map(parseSharedPerson)
        .filter((person): person is SharedTaskPerson => person !== null)
    : [];

  return {
    requestId:
      typeof value.requestId === "string" && value.requestId
        ? value.requestId
        : null,
    requestIds: Array.isArray(value.requestIds)
      ? value.requestIds.filter(
          (id): id is string => typeof id === "string" && id.length > 0,
        )
      : [],
    ownerId: value.ownerId,
    ownerName: value.ownerName.trim().slice(0, 24) || "unknown",
    role: value.role,
    status,
    people,
  };
}

export function parseTasks(value: unknown): Task[] {
  if (!Array.isArray(value)) return [];

  const tasks: Task[] = [];

  for (const item of value) {
    if (!isRecord(item) || typeof item.text !== "string") continue;

    const text = item.text.trim().slice(0, 120);
    if (!text) continue;

    const completed = item.completed === true;
    const createdAt = finiteNumber(item.createdAt) ?? Date.now();
    const completedAt = completed
      ? (finiteNumber(item.completedAt) ?? createdAt)
      : null;
    const deadline = normalizeDeadline(item.deadline);
    const originalDeadline =
      normalizeDeadline(item.originalDeadline) ?? deadline;
    const shiftDays = Math.max(
      0,
      Math.min(3650, Math.round(finiteNumber(item.shiftDays) ?? 0)),
    );
    const shiftCount = Math.max(
      0,
      Math.min(1000, Math.round(finiteNumber(item.shiftCount) ?? 0)),
    );
    const description =
      typeof item.description === "string"
        ? item.description.trim().slice(0, 600)
        : "";
    const rawProgress = finiteNumber(item.progress);
    const progress = completed
      ? 100
      : rawProgress === null
        ? 0
        : clampProgress(rawProgress);
    const createdBy =
      typeof item.createdBy === "string" && item.createdBy
        ? item.createdBy
        : null;
    const createdByName =
      typeof item.createdByName === "string" && item.createdByName
        ? item.createdByName.trim().slice(0, 24)
        : null;
    const assignedTo =
      typeof item.assignedTo === "string" && item.assignedTo
        ? item.assignedTo
        : null;
    const assignedToName =
      typeof item.assignedToName === "string" && item.assignedToName
        ? item.assignedToName.trim().slice(0, 24)
        : null;

    const progressNotes: ProgressNote[] = [];
    if (Array.isArray(item.progressNotes)) {
      for (const noteItem of item.progressNotes) {
        if (!isRecord(noteItem) || typeof noteItem.note !== "string") continue;

        const note = noteItem.note.trim().slice(0, 500);
        const noteProgress = finiteNumber(noteItem.progress);
        const noteCreatedAt = finiteNumber(noteItem.createdAt);

        if (!note || noteProgress === null || noteCreatedAt === null) continue;

        progressNotes.push({
          id:
            typeof noteItem.id === "string" && noteItem.id
              ? noteItem.id
              : createId(),
          progress: Math.min(100, Math.max(0, Math.round(noteProgress))),
          note,
          createdAt: noteCreatedAt,
          userId:
            typeof noteItem.userId === "string" && noteItem.userId
              ? noteItem.userId
              : null,
          username:
            typeof noteItem.username === "string" && noteItem.username
              ? noteItem.username.trim().slice(0, 24)
              : null,
        });
      }
    }

    let activity = parseActivity(item.activity);
    if (activity.length === 0) {
      // Older saves only kept notes, so rebuild a readable timeline from them.
      const fallback: TaskActivity[] = [
        createActivity({
          type: "created",
          progress: 0,
          message: "Task created",
          createdAt,
          userId: createdBy,
          username: createdByName,
        }),
        ...[...progressNotes]
          .sort((a, b) => a.createdAt - b.createdAt)
          .map((note) =>
            createActivity({
              type: "note",
              progress: note.progress,
              message: note.note,
              createdAt: note.createdAt,
              userId: note.userId,
              username: note.username,
            }),
          ),
      ];

      if (completed && completedAt !== null) {
        fallback.push(
          createActivity({
            type: "completed",
            progress: 100,
            message: "Completed the task",
            createdAt: completedAt,
            userId: createdBy,
            username: createdByName,
          }),
        );
      }

      activity = fallback
        .sort((a, b) => a.createdAt - b.createdAt)
        .slice(-MAX_ACTIVITY);
    }

    tasks.push({
      id: typeof item.id === "string" && item.id ? item.id : createId(),
      text,
      description,
      deadline,
      timing: parseTiming(item.timing),
      repeat: parseRepeat(item.repeat),
      priority: parsePriority(item.priority),
      category: parseCategory(item.category),
      originalDeadline,
      shiftDays,
      shiftCount,
      progress,
      progressNotes: progressNotes.slice(0, MAX_PROGRESS_NOTES),
      activity,
      completed,
      createdAt,
      completedAt,
      createdBy,
      createdByName,
      assignedTo,
      assignedToName,
      shared: parseSharedInfo(item.shared),
    });
  }

  return tasks;
}

export function parseHistory(value: unknown): HistoryEntry[] {
  if (!Array.isArray(value)) return [];

  const entries: HistoryEntry[] = [];

  for (const item of value) {
    if (!isRecord(item) || typeof item.text !== "string") continue;

    const text = item.text.trim().slice(0, 120);
    const completedAt = finiteNumber(item.completedAt);

    if (!text || completedAt === null || completedAt <= 0) continue;

    const description =
      typeof item.description === "string"
        ? item.description.trim().slice(0, 600)
        : "";
    const deadline = normalizeDeadline(item.deadline);
    const createdAt = finiteNumber(item.createdAt);
    const originalDeadline =
      normalizeDeadline(item.originalDeadline) ?? deadline;
    const shiftDays = Math.max(
      0,
      Math.min(3650, Math.round(finiteNumber(item.shiftDays) ?? 0)),
    );
    const shiftCount = Math.max(
      0,
      Math.min(1000, Math.round(finiteNumber(item.shiftCount) ?? 0)),
    );
    const userId =
      typeof item.userId === "string" && item.userId ? item.userId : null;
    const username =
      typeof item.username === "string" && item.username
        ? item.username.trim().slice(0, 24)
        : null;
    const createdBy =
      typeof item.createdBy === "string" && item.createdBy
        ? item.createdBy
        : null;
    const createdByName =
      typeof item.createdByName === "string" && item.createdByName
        ? item.createdByName.trim().slice(0, 24)
        : null;
    const assignedTo =
      typeof item.assignedTo === "string" && item.assignedTo
        ? item.assignedTo
        : null;
    const assignedToName =
      typeof item.assignedToName === "string" && item.assignedToName
        ? item.assignedToName.trim().slice(0, 24)
        : null;

    let activity = parseActivity(item.activity);
    if (activity.length === 0) {
      activity = [
        createActivity({
          type: "completed",
          progress: 100,
          message: "Completed the task",
          createdAt: completedAt,
          userId,
          username,
        }),
      ];
    }

    entries.push({
      id: typeof item.id === "string" && item.id ? item.id : createId(),
      taskId: typeof item.taskId === "string" ? item.taskId : null,
      text,
      description,
      deadline,
      originalDeadline,
      shiftDays,
      shiftCount,
      createdAt,
      timing: parseTiming(item.timing),
      repeat: parseRepeat(item.repeat),
      outcome: item.outcome === "missed" ? "missed" : "completed",
      priority: parsePriority(item.priority),
      category: parseCategory(item.category),
      progress: clampProgress(finiteNumber(item.progress) ?? 100),
      activity,
      completedAt,
      userId,
      username,
      createdBy,
      createdByName,
      assignedTo,
      assignedToName,
      shared: parseSharedInfo(item.shared),
    });
  }

  return entries
    .sort((a, b) => b.completedAt - a.completedAt)
    .slice(0, MAX_HISTORY);
}

export function createInitialHistory(tasks: Task[]): HistoryEntry[] {
  return tasks
    .filter((task) => task.completed)
    .map((task): HistoryEntry => {
      const completedAt = task.completedAt || task.createdAt || Date.now();
      const activity =
        task.activity.length > 0
          ? task.activity
          : [
              createActivity({
                type: "completed",
                progress: 100,
                message: "Completed the task",
                createdAt: completedAt,
                userId: task.createdBy,
                username: task.createdByName,
              }),
            ];

      return {
        id: createId(),
        taskId: task.id,
        text: task.text,
        description: task.description,
        deadline: task.deadline,
        originalDeadline: task.originalDeadline,
        shiftDays: task.shiftDays,
        shiftCount: task.shiftCount,
        createdAt: task.createdAt,
        timing: task.timing,
        repeat: task.repeat,
        outcome: "completed",
        priority: task.priority,
        category: task.category,
        progress: 100,
        activity,
        completedAt,
        userId: task.createdBy,
        username: task.createdByName,
        createdBy: task.createdBy,
        createdByName: task.createdByName,
        assignedTo: task.assignedTo,
        assignedToName: task.assignedToName,
        shared: task.shared ?? null,
      };
    })
    .sort((a, b) => b.completedAt - a.completedAt);
}

/**
 * Reads data left behind by the old localStorage version. Returns `null` when
 * there is nothing to migrate so an intentionally empty server file stays empty.
 */
export function readLegacyData(): TallyData | null {
  try {
    const rawTasks = localStorage.getItem(LEGACY_TASK_STORAGE_KEY);
    const rawHistory = localStorage.getItem(LEGACY_HISTORY_STORAGE_KEY);
    if (rawTasks === null && rawHistory === null) return null;

    let tasks: Task[] = [];
    if (rawTasks !== null) {
      try {
        tasks = parseTasks(JSON.parse(rawTasks));
      } catch {
        tasks = [];
      }
    }

    let history: HistoryEntry[] | null = null;
    if (rawHistory !== null) {
      try {
        history = parseHistory(JSON.parse(rawHistory));
      } catch {
        history = [];
      }
    }

    return {
      tasks,
      history: history ?? createInitialHistory(tasks),
    };
  } catch {
    return null;
  }
}

export function clearLegacyData(): void {
  try {
    localStorage.removeItem(LEGACY_TASK_STORAGE_KEY);
    localStorage.removeItem(LEGACY_HISTORY_STORAGE_KEY);
  } catch {
    // Nothing else to do if browser storage is unavailable.
  }
}

export function formatToday(): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());
}

export function formatHistoryDate(date: Date): string {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfThatDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDifference = Math.round((startOfToday - startOfThatDay) / 86_400_000);
  const time = historyTimeFormatter.format(date);

  if (dayDifference === 0) return `Today at ${time}`;
  if (dayDifference === 1) return `Yesterday at ${time}`;
  return `${historyDateFormatter.format(date)} at ${time}`;
}

/* ---------- Deadlines ---------- */

const deadlineFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

const deadlineTimeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});

const deadlineLongFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
});

const forecastDateFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
});

const forecastDateYearFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
});

/** "Wed, Jan 7" — a short date for the forecast's realistic finish. */
export function formatForecastDate(date: Date): string {
  const formatter =
    date.getFullYear() === new Date().getFullYear()
      ? forecastDateFormatter
      : forecastDateYearFormatter;
  return formatter.format(date);
}

const deadlinePattern =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/;

function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}

export type DeadlineState = "overdue" | "today" | "soon" | "later";
/**
 * `planned` and `ready` belong to scheduled tasks: still ahead versus at or
 * past the moment when the task should be done.
 */
export type TimingState = DeadlineState | "planned" | "ready";

export interface TimingInfo {
  /** Short label shown in the task row. */
  label: string;
  /** Longer label for hover text and screen readers. */
  fullLabel: string;
  state: TimingState;
  timing: TaskTiming;
}

/**
 * Accepts `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm` and returns a canonical local
 * date-time string. Date-only values become the end of that day.
 */
export function normalizeDeadline(value: unknown): string | null {
  if (typeof value !== "string") return null;

  const match = deadlinePattern.exec(value.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hasTime = match[4] !== undefined;
  const hours = hasTime ? Number(match[4]) : 23;
  const minutes = hasTime ? Number(match[5]) : 59;
  const seconds = match[6] === undefined ? 0 : Number(match[6]);

  if (hours > 23 || minutes > 59 || seconds > 59) return null;

  const date = new Date(year, month - 1, day, hours, minutes, seconds, 0);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hours ||
    date.getMinutes() !== minutes
  ) {
    return null;
  }

  return `${pad(year, 4)}-${pad(month)}-${pad(day)}T${pad(hours)}:${pad(minutes)}`;
}

export function parseDeadlineDate(deadline: string): Date | null {
  const normalized = normalizeDeadline(deadline);
  if (!normalized) return null;

  const match = deadlinePattern.exec(normalized);
  if (!match) return null;

  return new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    0,
    0,
  );
}

export function isValidDeadline(value: unknown): value is string {
  return normalizeDeadline(value) !== null;
}

/**
 * Whole calendar days between two task times, later dates positive. Uses the
 * day itself rather than the clock time, because "moved by 2 days" means the
 * same time two days later even if only the date changed.
 */
export function calendarDayDifference(
  from: string | null,
  to: string | null,
): number | null {
  if (!from || !to) return null;
  const start = parseDeadlineDate(from);
  const end = parseDeadlineDate(to);
  if (!start || !end) return null;

  const startDay = Date.UTC(
    start.getFullYear(),
    start.getMonth(),
    start.getDate(),
  );
  const endDay = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.round((endDay - startDay) / 86_400_000);
}

/** Moves a task time by a whole number of days, keeping its clock time. */
export function addDaysToDeadline(
  deadline: string | null,
  days: number,
): string | null {
  if (!deadline) return null;
  const date = parseDeadlineDate(deadline);
  if (!date) return null;
  date.setDate(date.getDate() + Math.round(days));
  return formatTaskTime(date);
}

/**
 * Describes a task's time in the wording that matches its timing mode.
 * Deadlines keep the familiar "Due …" labels; scheduled tasks say "At …" and
 * switch from `planned` to `ready` once their moment arrives.
 */
export function describeTiming(
  time: string | null,
  timing: TaskTiming,
  completed: boolean,
): TimingInfo | null {
  if (!time) return null;

  const date = parseDeadlineDate(time);
  if (!date) return null;

  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const startOfDue = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
  const dayDifference = Math.round((startOfDue - startOfToday) / 86_400_000);
  const clock = deadlineTimeFormatter.format(date);
  const shortDate = deadlineFormatter.format(date);
  const longDate = deadlineLongFormatter.format(date);

  if (timing === "scheduled") {
    const ready = date.getTime() <= now.getTime();

    let label: string;
    if (dayDifference === 0) {
      label = `At ${clock} today`;
    } else if (dayDifference === 1) {
      label = `At ${clock} tomorrow`;
    } else if (dayDifference === -1) {
      label = `At ${clock} yesterday`;
    } else {
      label = `At ${clock}, ${shortDate}`;
    }

    return {
      label,
      fullLabel: `Scheduled: ${longDate} at ${clock}${
        ready && !completed ? " (ready now)" : ""
      }`,
      state: ready ? "ready" : "planned",
      timing,
    };
  }

  const overdue = !completed && date.getTime() < now.getTime();

  let label: string;
  if (dayDifference === 0) {
    label = `Due today, ${clock}`;
  } else if (dayDifference === 1) {
    label = `Due tomorrow, ${clock}`;
  } else if (dayDifference === -1) {
    label = `Due yesterday, ${clock}`;
  } else {
    label = `Due ${shortDate}, ${clock}`;
  }

  let state: DeadlineState = "later";
  if (overdue) {
    state = "overdue";
  } else if (dayDifference === 0) {
    state = "today";
  } else if (!completed && date.getTime() - now.getTime() <= 2 * 86_400_000) {
    state = "soon";
  }

  let fullLabel = `Deadline: ${longDate} at ${clock}`;
  if (overdue) {
    fullLabel += " (overdue)";
  }

  return { label, fullLabel, state, timing };
}

function formatDuration(durationMs: number): string {
  const totalMinutes = Math.max(1, Math.floor(durationMs / 60_000));

  if (totalMinutes < 60) return `${totalMinutes} min`;

  const totalHours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (totalHours < 24) {
    return minutes > 0 ? `${totalHours}h ${minutes}m` : `${totalHours}h`;
  }

  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;

  return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
}

/** Returns a phrase such as `2h 15m late`, or `null` when completed on time. */
export function formatLateness(
  deadline: string | null,
  completedAt: number,
): string | null {
  if (!deadline) return null;

  const due = parseDeadlineDate(deadline);
  if (!due) return null;

  const difference = completedAt - due.getTime();
  if (difference <= 0) return null;

  return `${formatDuration(difference)} late`;
}

/* ---------- Repeating tasks ---------- */

/** Formats a local date the same way task times are stored. */
export function formatTaskTime(date: Date): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The next start, keeping the same clock time and clamping short months. */
function shiftOccurrence(date: Date, repeat: TaskRepeat): Date {
  const every = Math.max(MIN_REPEAT_EVERY, repeat.every);

  if (repeat.unit === "month") {
    const targetMonth = date.getMonth() + every;
    const year = date.getFullYear() + Math.floor(targetMonth / 12);
    const month = ((targetMonth % 12) + 12) % 12;
    const lastDay = new Date(year, month + 1, 0).getDate();
    return new Date(
      year,
      month,
      Math.min(date.getDate(), lastDay),
      date.getHours(),
      date.getMinutes(),
      0,
      0,
    );
  }

  const days = repeat.unit === "week" ? every * 7 : every;
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + days,
    date.getHours(),
    date.getMinutes(),
    0,
    0,
  );
}

export interface RecurringRollover {
  tasks: Task[];
  /** Missed occurrences, newest first. */
  history: HistoryEntry[];
}

/**
 * Moves repeating tasks forward to the occurrence current at `now`.
 *
 * An occurrence ends when the next one is due to start. If it was completed,
 * its completion is already in history; if not, a `missed` entry is written
 * so nothing silently disappears. The task itself resets to the new
 * occurrence (open, 0%, no notes) and keeps its repeat interval.
 */
export function rolloverRecurringTasks(
  tasks: Task[],
  now: number,
  actor: { userId: string | null; username: string | null },
  holdCompletedMs = 0,
): RecurringRollover | null {
  const missed: HistoryEntry[] = [];
  let changed = false;

  const nextTasks = tasks.map((task) => {
    if (!task.repeat || !task.deadline) return task;

    // Keep a just-finished occurrence in place until its undo window ends, so
    // unticking it can still cancel the completion.
    if (
      holdCompletedMs > 0 &&
      task.completed &&
      task.completedAt !== null &&
      task.completedAt + holdCompletedMs > now
    ) {
      return task;
    }

    let first = parseDeadlineDate(task.deadline);
    if (!first) return task;

    let occurrence = first;
    let occurrenceStart = task.createdAt;
    let completed = task.completed;
    let completedAt = task.completedAt;
    let progress = task.progress;
    let progressNotes = task.progressNotes;
    let activity = task.activity;
    let advanced = false;
    let guard = 0;

    // A missed occurrence is recorded for every interval that has fully
    // elapsed. The guard keeps a very stale task from blocking the UI.
    while (guard < MAX_HISTORY) {
      const next = shiftOccurrence(occurrence, task.repeat);
      const nextTime = next.getTime();
      if (nextTime > now) break;

      if (!completed) {
        const miss = createActivity({
          type: "missed",
          progress,
          message: "Missed this occurrence",
          createdAt: nextTime,
          userId: actor.userId,
          username: actor.username,
        });

        missed.push({
          id: createId(),
          taskId: task.id,
          text: task.text,
          description: task.description,
          deadline: formatTaskTime(occurrence),
          originalDeadline:
            task.originalDeadline ?? formatTaskTime(occurrence),
          shiftDays: task.shiftDays,
          shiftCount: task.shiftCount,
          createdAt: occurrenceStart,
          timing: task.timing,
          repeat: task.repeat,
          outcome: "missed",
          priority: task.priority,
          category: task.category,
          progress,
          activity: appendActivity(activity, miss),
          completedAt: nextTime,
          userId: null,
          username: null,
          createdBy: task.createdBy,
          createdByName: task.createdByName,
          assignedTo: task.assignedTo,
          assignedToName: task.assignedToName,
          shared: task.shared ?? null,
        });
      }

      occurrence = next;
      occurrenceStart = nextTime;
      completed = false;
      completedAt = null;
      progress = 0;
      progressNotes = [];
      activity = [
        createActivity({
          type: "recurred",
          progress: 0,
          message: "Next occurrence started",
          createdAt: nextTime,
          userId: actor.userId,
          username: actor.username,
        }),
      ];
      advanced = true;
      guard += 1;
    }

    if (!advanced) return task;

    changed = true;
    return {
      ...task,
      deadline: formatTaskTime(occurrence),
      originalDeadline: formatTaskTime(occurrence),
      shiftDays: 0,
      shiftCount: 0,
      completed,
      completedAt,
      progress,
      progressNotes,
      activity,
    };
  });

  if (!changed) return null;

  missed.sort((a, b) => b.completedAt - a.completedAt);
  return { tasks: nextTasks, history: missed };
}


