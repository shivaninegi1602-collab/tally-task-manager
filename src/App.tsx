import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ComponentType,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import DashboardView from "./components/DashboardView";
import CategorySelect from "./components/CategorySelect";
import HistoryDialog from "./components/HistoryDialog";
import AuthScreen from "./components/AuthScreen";
import DeleteSharedDialog from "./components/DeleteSharedDialog";
import PageHeader from "./components/PageHeader";
import PeopleDialog from "./components/PeopleDialog";
import ProfileDialog from "./components/ProfileDialog";
import SharedTasksDialog from "./components/SharedTasksDialog";
import ShiftRiskHint from "./components/ShiftRiskHint";
import SpaceDialog from "./components/SpaceDialog";
import TaskItem from "./components/TaskItem";
import TeamsView from "./components/TeamsView";
import ThemeSwitch from "./components/ThemeSwitch";
import {
  CheckIcon,
  ChevronDownIcon,
  ClockIcon,
  CloseIcon,
  DashboardIcon,
  LogoutIcon,
  PersonIcon,
  PlusIcon,
  TasksIcon,
  UndoIcon,
  UsersIcon,
} from "./components/Icons";
import {
  MAX_HISTORY,
  MAX_PROGRESS_NOTES,
  MAX_CUSTOM_CATEGORIES,
  appendActivity,
  clearLegacyData,
  createActivity,
  createId,
  DEFAULT_CATEGORY,
  DEFAULT_PRIORITY,
  DEFAULT_TIMING,
  describeRepeat,
  describeTiming,
  calendarDayDifference,
  formatForecastDate,
  formatToday,
  MAX_REPEAT_EVERY,
  mergeCategories,
  MIN_REPEAT_EVERY,
  NO_PRIORITY_LABEL,
  normalizeCategoryName,
  normalizeDeadline,
  parseDeadlineDate,
  parsePriority,
  PRIORITIES,
  PRIORITY_LABELS,
  readLegacyData,
  REPEAT_UNIT_LABELS,
  REPEAT_UNITS,
  rolloverRecurringTasks,
  type Filter,
  type HistoryEntry,
  type RepeatUnit,
  type TaskCategory,
  type SharedDeleteScope,
  type SharedEditScope,
  type SharedTaskInfo,
  type TaskPriority,
  type ProgressNote,
  type Task,
  type TaskActivity,
  type TaskDraft,
  type TaskRepeat,
  type TaskTiming,
} from "./lib/storage";
import {
  ApiError,
  createSharedTask,
  deleteLearningData,
  deleteSharedTask,
  fetchContacts,
  fetchData,
  fetchLearning,
  fetchSession,
  fetchSharedTasks,
  fetchSpaces,
  flushData,
  logout,
  saveData,
  setLearningConsent as saveLearningConsent,
  updateSharedCompletion,
  updateSharedDetails,
  updateTheme,
  type AuthUser,
  type LearningSnapshot,
  type SharedTaskRequest,
  type Space,
  type SpaceMember,
  type ThemePreference,
} from "./lib/api";
import {
  plainShiftVerdict,
  realisticFinishDate,
  scoreDraftShiftRisk,
  type ShiftRisk,
} from "./lib/shiftRisk";
import LearningConsentDialog from "./components/LearningConsentDialog";
import {
  buildLearningProfile,
  personalizeShiftRisk,
  type ForecastSuggestion,
} from "./lib/learning";
import {
  applyTheme,
  cacheTheme,
  readCachedTheme,
  watchSystemTheme,
} from "./lib/theme";

const filterOptions: Array<{ key: Filter; label: string }> = [
  { key: "all", label: "All" },
  { key: "overdue", label: "Overdue" },
  { key: "active", label: "Active" },
  { key: "completed", label: "Done" },
];

const sectionKeys = [
  "dashboard",
  "tasks",
  "history",
  "teams",
  "people",
] as const;

type Section = (typeof sectionKeys)[number];

interface SectionNavItem {
  key: Section;
  label: string;
  group: "Workspace" | "Connect";
  Icon: ComponentType<{ className?: string }>;
}

const sectionNav: SectionNavItem[] = [
  { key: "dashboard", label: "Dashboard", group: "Workspace", Icon: DashboardIcon },
  { key: "tasks", label: "Tasks", group: "Workspace", Icon: TasksIcon },
  { key: "history", label: "History", group: "Workspace", Icon: ClockIcon },
  { key: "teams", label: "Teams", group: "Connect", Icon: UsersIcon },
  { key: "people", label: "People", group: "Connect", Icon: PersonIcon },
];

function readSection(): Section {
  const raw = window.location.hash.replace(/^#\/?/, "").trim();
  return sectionKeys.includes(raw as Section) ? (raw as Section) : "dashboard";
}

/** How long a finished task stays visible before it settles into history. */
const COMPLETION_VISIBLE_MS = 15_000;

function isRecentlyCompleted(task: Task, at: number): boolean {
  return (
    task.completed &&
    task.completedAt !== null &&
    task.completedAt + COMPLETION_VISIBLE_MS > at
  );
}

function completionSecondsLeft(task: Task, at: number): number | null {
  if (!task.completed || task.completedAt === null) return null;
  const remaining = task.completedAt + COMPLETION_VISIBLE_MS - at;
  return remaining > 0 ? Math.ceil(remaining / 1000) : null;
}

function isTaskOverdue(task: Task): boolean {
  // Scheduled "do at" tasks are never overdue; only deadlines can pass.
  if (task.timing === "scheduled") return false;
  return (
    describeTiming(task.deadline, task.timing, task.completed)?.state ===
    "overdue"
  );
}

/** Task times are stored as local `YYYY-MM-DDTHH:mm` strings. */
function deadlineTimestamp(task: Task): number | null {
  if (!task.deadline) return null;
  const date = parseDeadlineDate(task.deadline);
  return date ? date.getTime() : null;
}

/**
 * Active tasks first, then by nearest deadline. Tasks without a deadline sit
 * below dated ones, and completed tasks settle beneath everything still open.
 */
function compareTasksByDeadline(a: Task, b: Task): number {
  if (a.completed !== b.completed) return a.completed ? 1 : -1;

  const aTime = deadlineTimestamp(a);
  const bTime = deadlineTimestamp(b);

  if (aTime === null && bTime === null) return 0;
  if (aTime === null) return 1;
  if (bTime === null) return -1;
  return aTime - bTime;
}

type PendingFocus = { id?: string; index: number } | "input";

interface PendingSharedDelete {
  requestId: string;
  taskId: string | null;
  taskText: string;
  otherNames: string[];
  canRemoveBoth: boolean;
  source: "task" | "shared";
}

function escapeSelector(value: string): string {
  if (window.CSS && typeof window.CSS.escape === "function") {
    return window.CSS.escape(value);
  }
  return value.replace(/["\\]/g, "\\$&");
}

function normalizeRecipient(value: string): string {
  return value.trim().replace(/^@+/, "").replace(/\s+/g, "");
}

/** Adds comma/semicolon separated names to a recipient list without duplicates. */
function mergeRecipients(base: string[], raw: string): string[] {
  const next = [...base];
  for (const part of raw.split(/[,;\n]+/)) {
    const value = normalizeRecipient(part);
    if (
      value &&
      !next.some((entry) => entry.toLowerCase() === value.toLowerCase())
    ) {
      next.push(value);
    }
  }
  return next;
}

/**
 * Copies the server's authoritative `shared` metadata onto the local tasks
 * without disturbing any other edits in progress. Returns the same array when
 * nothing changed so an idle poll does not trigger an autosave.
 */
function mergeSharedMetadata(current: Task[], remote: Task[]): Task[] {
  const byId = new Map(remote.map((task) => [task.id, task]));
  let changed = false;
  const next = current.map((task) => {
    const source = byId.get(task.id);
    if (!source) return task;
    const before = JSON.stringify(task.shared ?? null);
    const after = JSON.stringify(source.shared ?? null);
    if (before === after) return task;
    changed = true;
    return { ...task, shared: source.shared ?? null };
  });
  return changed ? next : current;
}

function sharingErrorNotice(error: unknown): string {
  if (error instanceof ApiError && error.status === 404) {
    return "Sharing isn’t available on this server yet. Restart `npm run dev`, then refresh this page.";
  }
  if (error instanceof ApiError && error.status === 401) {
    return "Your session expired. Please sign in again.";
  }
  if (error instanceof ApiError) return error.message;
  return "Can’t reach the sharing service right now. Check that `npm run dev` is running.";
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [theme, setTheme] = useState<ThemePreference>(() => readCachedTheme());
  const [authNotice, setAuthNotice] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(null);
  const [dataKey, setDataKey] = useState<string | null>(null);
  const [section, setSection] = useState<Section>(() => readSection());
  const [spaceDialog, setSpaceDialog] = useState<
    { mode: "create" } | { mode: "manage"; spaceId: string } | null
  >(null);
  const [spaceNotice, setSpaceNotice] = useState("");
  const [sharingNotice, setSharingNotice] = useState("");
  const [contacts, setContacts] = useState<SpaceMember[]>([]);
  const [sharedRequests, setSharedRequests] = useState<{
    incoming: SharedTaskRequest[];
    outgoing: SharedTaskRequest[];
  }>({ incoming: [], outgoing: [] });
  const [sharedDelete, setSharedDelete] = useState<PendingSharedDelete | null>(
    null,
  );
  const [filter, setFilter] = useState<Filter>("all");
  const [inputValue, setInputValue] = useState("");
  const [descriptionValue, setDescriptionValue] = useState("");
  const [deadlineValue, setDeadlineValue] = useState("");
  const [timingValue, setTimingValue] = useState<TaskTiming>(DEFAULT_TIMING);
  const [repeatValue, setRepeatValue] = useState<TaskRepeat | null>(null);
  const [repeatError, setRepeatError] = useState(false);
  const [priorityValue, setPriorityValue] = useState<TaskPriority>(DEFAULT_PRIORITY);
  const [categoryValue, setCategoryValue] =
    useState<TaskCategory>(DEFAULT_CATEGORY);
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [assigneeValue, setAssigneeValue] = useState("");
  const [shareValue, setShareValue] = useState("");
  const [shareRecipients, setShareRecipients] = useState<string[]>([]);
  const [saveContact, setSaveContact] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [inputError, setInputError] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [announcement, setAnnouncement] = useState("");
  const [shiftNotice, setShiftNotice] = useState<{
    taskId: string;
    text: string;
    risk: ShiftRisk;
    leadDays: number;
    deadline: string;
    shiftDays: number | null;
    suggestions: ForecastSuggestion[];
  } | null>(null);
  const [learning, setLearning] = useState<LearningSnapshot | null>(null);
  const [learningConsentOpen, setLearningConsentOpen] = useState(false);
  const [learningBusy, setLearningBusy] = useState(false);
  const [learningError, setLearningError] = useState("");

  const inputRef = useRef<HTMLInputElement>(null);
  const taskListRef = useRef<HTMLUListElement>(null);
  const pendingFocusRef = useRef<PendingFocus | null>(null);
  const announceTimerRef = useRef<number | undefined>(undefined);

  const today = useMemo(() => formatToday(), []);

  const activeSpace = useMemo(
    () => spaces.find((space) => space.id === activeSpaceId) ?? null,
    [spaces, activeSpaceId],
  );
  const spaceKey = activeSpaceId ? `space:${activeSpaceId}` : "personal";
  const showAuthors = activeSpace !== null;
  const isSpaceOwner = activeSpace?.ownerId === user?.id;
  const pendingSharedCount = sharedRequests.incoming.length;

  // Personal counters are rebuilt from the open personal list. While a shared
  // list is open, the last saved private profile stands in for it.
  const personalLearning = useMemo(() => {
    if (!user?.learningConsent) return null;
    if (activeSpaceId !== null) return learning?.personal ?? null;
    return buildLearningProfile(tasks, history);
  }, [user?.learningConsent, activeSpaceId, learning?.personal, tasks, history]);

  const sharedLearning = learning?.shared ?? null;

  // Live reschedule forecast for the draft task. With consent, Tally blends
  // what this person (and other consenting people) have seen into the base model.
  const composerForecast = useMemo(() => {
    const base = scoreDraftShiftRisk(
      {
        deadline: deadlineValue || null,
        priority: priorityValue,
        repeat: repeatValue,
      },
      now,
    );
    if (!base.risk || !user?.learningConsent) {
      return { ...base, personalized: null };
    }

    const personalized = personalizeShiftRisk(
      base.risk,
      {
        leadDays: base.leadDays,
        deadline: deadlineValue || null,
        priority: priorityValue,
        category: categoryValue,
        repeat: repeatValue,
        timing: timingValue,
        text: inputValue,
        description: descriptionValue,
        now,
      },
      personalLearning,
      sharedLearning,
    );

    return { ...base, risk: personalized.risk, personalized };
  }, [
    activeSpaceId,
    categoryValue,
    deadlineValue,
    descriptionValue,
    inputValue,
    now,
    personalLearning,
    priorityValue,
    repeatValue,
    sharedLearning,
    timingValue,
    user?.learningConsent,
  ]);

  // Built-in categories, the ones this list added, and any category already in
  // use — so older tasks never end up with a value that cannot be picked again.
  const categoryOptions = useMemo(
    () =>
      mergeCategories(customCategories, [
        ...tasks.map((task) => task.category),
        ...history.map((entry) => entry.category),
      ]),
    [customCategories, tasks, history],
  );

  function handleCreateCategory(name: string) {
    const cleaned = normalizeCategoryName(name);
    if (!cleaned) return;
    setCustomCategories((current) =>
      current.some(
        (existing) => existing.toLowerCase() === cleaned.toLowerCase(),
      )
        ? current
        : [...current, cleaned].slice(0, MAX_CUSTOM_CATEGORIES),
    );
  }

  const shiftNoticeVerdict = shiftNotice
    ? plainShiftVerdict(
        shiftNotice.risk,
        shiftNotice.leadDays,
        shiftNotice.shiftDays,
      )
    : null;
  const shiftNoticeFinish =
    shiftNotice && shiftNoticeVerdict
      ? realisticFinishDate(shiftNotice.deadline, shiftNoticeVerdict.shiftDays)
      : null;

  const visibleTasks = useMemo(() => {
    let filtered = tasks;
    if (filter === "overdue") filtered = tasks.filter(isTaskOverdue);
    else if (filter === "active") {
      filtered = tasks.filter((task) => !task.completed);
    } else if (filter === "completed") {
      filtered = tasks.filter((task) => task.completed);
    } else {
      // Finished tasks stay for 15 seconds, then settle into history.
      filtered = tasks.filter(
        (task) => !task.completed || isRecentlyCompleted(task, now),
      );
    }

    // [...filtered] keeps the sort stable without mutating the source array.
    return [...filtered].sort(compareTasksByDeadline);
  }, [filter, tasks, now]);

  const allVisibleCount = useMemo(
    () =>
      tasks.filter((task) => !task.completed || isRecentlyCompleted(task, now))
        .length,
    [tasks, now],
  );
  const hasRecentCompletions = tasks.some((task) =>
    isRecentlyCompleted(task, now),
  );

  const completedCount = useMemo(
    () => tasks.filter((task) => task.completed).length,
    [tasks],
  );
  const overdueCount = useMemo(
    () => tasks.filter(isTaskOverdue).length,
    [tasks],
  );
  const activeCount = tasks.length - completedCount;

  const summary =
    tasks.length === 0
      ? "No tasks yet"
      : activeCount === 0
        ? "All done — nice work"
        : `${activeCount} ${activeCount === 1 ? "task" : "tasks"} left · ${completedCount} done`;

  const historyBadge = history.length > 99 ? "99+" : String(history.length);
  const teamRequestCount = spaces.reduce(
    (total, space) => total + space.requests.length,
    0,
  );

  const emptyMessage = !ready
    ? {
        title: "Loading your tasks…",
        text: "Fetching your saved list from the local server.",
      }
    : filter === "active" && tasks.length > 0
      ? {
          title: "All clear",
          text: "Nothing left on your list. Take a breath.",
        }
      : filter === "overdue" && tasks.length > 0
        ? {
            title: "Nothing overdue",
            text: "No deadlines have passed. Nicely paced.",
          }
        : filter === "completed" && tasks.length > 0
          ? {
              title: "Nothing finished yet",
              text: "Check off a task and it will show up here.",
            }
          : filter === "all" && tasks.length > 0 && activeCount === 0
            ? {
                title: "All clear",
                text: "Finished tasks move to history after 15 seconds.",
              }
            : tasks.length === 0
              ? activeSpace
                ? {
                    title: "An empty shared list",
                    text: "Add the first task for everyone here.",
                  }
                : {
                    title: "A fresh page",
                    text: "Add your first task above. Small steps count.",
                  }
              : {
                  title: "Nothing here",
                  text: "Add a task above to get started.",
                };

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (theme !== "system") return;
    return watchSystemTheme(() => applyTheme("system"));
  }, [theme]);

  useEffect(() => {
    function syncSection() {
      setSection(readSection());
    }

    window.addEventListener("hashchange", syncSection);

    if (!window.location.hash) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}#/dashboard`,
      );
    }

    return () => window.removeEventListener("hashchange", syncSection);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const message = params.get("authError");
    if (!message) return;

    setAuthNotice(message);
    params.delete("authError");
    const search = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${search ? `?${search}` : ""}${
        window.location.hash
      }`,
    );
  }, []);

  useEffect(() => {
    // A slow tick keeps planned tasks and repeats fresh; while a finished task
    // is still settling, tick every second so its countdown stays accurate.
    setNow(Date.now());
    const timer = window.setInterval(
      () => setNow(Date.now()),
      hasRecentCompletions ? 1000 : 30_000,
    );
    return () => window.clearInterval(timer);
  }, [hasRecentCompletions]);

  // A forecast belongs to the task, list, and account it was created in.
  useEffect(() => {
    setShiftNotice(null);
  }, [spaceKey, user?.id]);

  // Move repeating tasks to their current occurrence and archive anything
  // that lapsed. This runs whenever the clock ticks or a list is (re)loaded.
  useEffect(() => {
    if (!user || !ready || dataKey !== spaceKey) return;

    const rolled = rolloverRecurringTasks(
      tasks,
      Date.now(),
      {
        userId: null,
        username: null,
      },
      COMPLETION_VISIBLE_MS,
    );
    if (!rolled) return;

    setTasks(rolled.tasks);
    if (rolled.history.length > 0) {
      setHistory((current) =>
        [...rolled.history, ...current]
          .sort((a, b) => b.completedAt - a.completedAt)
          .slice(0, MAX_HISTORY),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, tasks, ready, user, dataKey, spaceKey]);

  useEffect(() => {
    let cancelled = false;

    fetchSession()
      .then((session) => {
        if (cancelled) return;
        setUser(session);
        if (session) {
          setTheme(session.theme);
          cacheTheme(session.theme);
          applyTheme(session.theme);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAuthNotice(
            "Can't reach the local data server. Start it with `npm run dev`, then try again.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setAuthChecked(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setSpaces([]);
      setActiveSpaceId(null);
      return;
    }

    let cancelled = false;

    fetchSpaces()
      .then((list) => {
        if (cancelled) return;
        setSpaces(list);
        setActiveSpaceId((current) =>
          current && list.some((space) => space.id === current)
            ? current
            : null,
        );
      })
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) {
          expireSession();
          return;
        }
        setSpaceNotice("Can't load your shared lists right now.");
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  useEffect(() => {
    if (!user) {
      setContacts([]);
      setSharedRequests({ incoming: [], outgoing: [] });
      return;
    }

    let cancelled = false;

    Promise.all([fetchContacts(), fetchSharedTasks()])
      .then(([people, requests]) => {
        if (cancelled) return;
        setContacts(people);
        setSharedRequests(requests);
        setSharingNotice("");
      })
      .catch((error) => {
        if (cancelled) return;
        handleSharingError(error);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  useEffect(() => {
    if (!user) {
      setLearning(null);
      setLearningConsentOpen(false);
      setLearningError("");
      return;
    }

    let cancelled = false;
    if (user.learningDecidedAt === null) {
      setLearningConsentOpen(true);
    }

    fetchLearning()
      .then((snapshot) => {
        if (cancelled) return;
        setLearning(snapshot);
        setLearningError("");
        if (snapshot.decidedAt === null) {
          setLearningConsentOpen(true);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) {
          expireSession();
          return;
        }
        setLearningError("Tally could not load the learning settings just now.");
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (!user) {
      setTasks([]);
      setHistory([]);
      setCustomCategories([]);
      setReady(false);
      setDataKey(null);
      return;
    }

    let cancelled = false;
    const spaceId = activeSpaceId;
    const key = spaceId ? `space:${spaceId}` : "personal";

    setReady(false);
    setDataKey(null);
    setTasks([]);
    setHistory([]);
    setStorageError(false);

    async function load() {
      try {
        const data = await fetchData(spaceId);
        let next = data;

        if (spaceId === null) {
          const legacy = readLegacyData();
          const serverEmpty =
            data.tasks.length === 0 && data.history.length === 0;

          if (serverEmpty && legacy) {
            next = legacy;
            await saveData(next, null);
          }
        }

        if (cancelled) return;
        setTasks(next.tasks);
        setHistory(next.history);
        setCustomCategories(next.categories ?? []);
        setDataKey(key);
        setReady(true);
      } catch (error) {
        if (cancelled) return;

        if (error instanceof ApiError && error.status === 401) {
          expireSession();
          return;
        }

        if (
          spaceId !== null &&
          error instanceof ApiError &&
          error.status === 404
        ) {
          handleSpaceGone(spaceId);
          return;
        }

        const legacy = spaceId === null ? readLegacyData() : null;
        if (legacy) {
          setTasks(legacy.tasks);
          setHistory(legacy.history);
          setCustomCategories(legacy.categories ?? []);
        }
        setStorageError(true);
        setDataKey(key);
        setReady(true);
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
    // Only a different account should reload the lists. Profile changes such as
    // toggling learning consent replace the user object but must not reset tasks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, activeSpaceId]);

  useEffect(() => {
    if (!user || !ready || dataKey !== spaceKey) return;

    const spaceId = activeSpaceId;
    const timer = window.setTimeout(() => {
      saveData({ tasks, history, categories: customCategories }, spaceId)
        .then(() => {
          if (spaceId === null) clearLegacyData();
          setStorageError(false);
        })
        .catch((error) => {
          if (error instanceof ApiError && error.status === 401) {
            expireSession();
            return;
          }
          if (
            spaceId !== null &&
            error instanceof ApiError &&
            error.status === 404
          ) {
            handleSpaceGone(spaceId);
            return;
          }
          setStorageError(true);
        });
    }, 200);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    tasks,
    history,
    customCategories,
    ready,
    user,
    dataKey,
    spaceKey,
    activeSpaceId,
  ]);

  useEffect(() => {
    if (!user || !ready || dataKey !== spaceKey) return;

    const spaceId = activeSpaceId;
    const handlePageHide = () =>
      flushData({ tasks, history, categories: customCategories }, spaceId);
    window.addEventListener("pagehide", handlePageHide);

    return () => window.removeEventListener("pagehide", handlePageHide);
  }, [
    tasks,
    history,
    customCategories,
    ready,
    user,
    dataKey,
    spaceKey,
    activeSpaceId,
  ]);

  // Keep shared-task status fresh while the owner waits for people to accept,
  // or while someone completes their own copy. Only the `shared` metadata is
  // merged so unsaved edits elsewhere are never clobbered.
  useEffect(() => {
    if (!user || !ready || dataKey !== spaceKey) return;

    let cancelled = false;
    const spaceId = activeSpaceId;

    async function refresh() {
      if (document.visibilityState === "hidden") return;
      try {
        const data = await fetchData(spaceId);
        if (cancelled) return;
        setTasks((current) => mergeSharedMetadata(current, data.tasks));
        void loadSharedData();
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) expireSession();
      }
    }

    const handleVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(() => void refresh(), 10000);
    window.addEventListener("focus", handleVisible);
    document.addEventListener("visibilitychange", handleVisible);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", handleVisible);
      document.removeEventListener("visibilitychange", handleVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, ready, dataKey, spaceKey, activeSpaceId]);

  useEffect(() => {
    return () => window.clearTimeout(announceTimerRef.current);
  }, []);

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;

    pendingFocusRef.current = null;

    if (pending === "input") {
      inputRef.current?.focus({ preventScroll: true });
      return;
    }

    const list = taskListRef.current;
    if (!list) {
      inputRef.current?.focus({ preventScroll: true });
      return;
    }

    if (pending.id) {
      const currentTask = list.querySelector<HTMLInputElement>(
        `.task[data-id="${escapeSelector(pending.id)}"] .task__checkbox`,
      );
      if (currentTask) {
        currentTask.focus({ preventScroll: true });
        return;
      }
    }

    const checkboxes = list.querySelectorAll<HTMLInputElement>(".task__checkbox");
    if (checkboxes.length > 0) {
      checkboxes[Math.min(pending.index, checkboxes.length - 1)].focus({
        preventScroll: true,
      });
    } else {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [filter, tasks]);

  function navigate(next: Section) {
    setSection(next);
    const hash = `#/${next}`;
    if (window.location.hash !== hash) {
      window.location.hash = `/${next}`;
    }
  }

  function resetSection() {
    setSection("dashboard");
    if (window.location.hash !== "#/dashboard") {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}#/dashboard`,
      );
    }
  }

  function openManageSpace(spaceId?: string | null) {
    const id = spaceId ?? activeSpaceId;
    if (!id) return;
    setSpaceDialog({ mode: "manage", spaceId: id });
  }

  function announce(message: string) {
    window.clearTimeout(announceTimerRef.current);
    setAnnouncement("");
    announceTimerRef.current = window.setTimeout(() => {
      setAnnouncement(message);
    }, 30);
  }

  function clearAnnouncement() {
    window.clearTimeout(announceTimerRef.current);
    setAnnouncement("");
  }

  function expireSession() {
    setUser(null);
    setTasks([]);
    setHistory([]);
    setCustomCategories([]);
    setReady(false);
    setDataKey(null);
    setStorageError(false);
    setSpaces([]);
    setActiveSpaceId(null);
    setSpaceDialog(null);
    setSpaceNotice("");
    setSharingNotice("");
    setContacts([]);
    setSharedRequests({ incoming: [], outgoing: [] });
    setProfileOpen(false);
    setSharedDelete(null);
    setAssigneeValue("");
    setShareValue("");
    setShareRecipients([]);
    setLearning(null);
    setLearningConsentOpen(false);
    setLearningBusy(false);
    setLearningError("");
    clearAnnouncement();
    resetSection();
    setAuthNotice("Your session expired. Please sign in again.");
  }

  function selectSpace(spaceId: string | null) {
    if (spaceId === activeSpaceId) return;

    if (user && ready && dataKey === spaceKey) {
      void saveData(
        { tasks, history, categories: customCategories },
        activeSpaceId,
      ).catch(() => {
        // The switch should still happen if the last save fails.
      });
    }

    setSpaceNotice("");
    clearAnnouncement();
    setAssigneeValue("");
    setShareValue("");
    setShareRecipients([]);
    setActiveSpaceId(spaceId);
  }

  function handleSpaceGone(spaceId: string) {
    setSpaces((current) => current.filter((space) => space.id !== spaceId));
    setActiveSpaceId((current) => (current === spaceId ? null : current));
    setSpaceDialog((current) =>
      current?.mode === "manage" ? null : current,
    );
    setSpaceNotice("You no longer have access to that shared list.");
    setAssigneeValue("");
    clearAnnouncement();
  }

  function handleSpaceCreated(space: Space) {
    setSpaces((current) =>
      current.some((entry) => entry.id === space.id)
        ? current
        : [...current, space],
    );
    setSpaceNotice("");
    clearAnnouncement();
    setAssigneeValue("");
    setActiveSpaceId(space.id);
  }

  function handleSpaceUpdated(space: Space) {
    setSpaces((current) =>
      current.map((entry) => (entry.id === space.id ? space : entry)),
    );
  }

  function handleSpaceRemoved(spaceId: string) {
    setSpaces((current) => current.filter((space) => space.id !== spaceId));
    setActiveSpaceId((current) => (current === spaceId ? null : current));
    setSpaceDialog(null);
    setSpaceNotice("");
    setAssigneeValue("");
    clearAnnouncement();
  }

  function handleThemeChange(nextTheme: ThemePreference) {
    setTheme(nextTheme);
    cacheTheme(nextTheme);
    applyTheme(nextTheme);

    if (!user) return;
    const accountId = user.id;

    updateTheme(nextTheme)
      .then((updated) => {
        setUser((current) =>
          current && current.id === accountId ? updated : current,
        );
      })
      .catch((error) => {
        if (error instanceof ApiError && error.status === 401) {
          expireSession();
        }
        // Otherwise the choice stays for this browser until the next change.
      });
  }

  function handleLearningConsent(consent: boolean) {
    if (!user || learningBusy) return;
    const accountId = user.id;

    setLearningBusy(true);
    setLearningError("");
    saveLearningConsent(consent)
      .then(({ learning: snapshot, user: updated }) => {
        setLearning(snapshot);
        setUser((current) =>
          current && current.id === accountId ? updated : current,
        );
        setLearningConsentOpen(false);
        announce(
          consent
            ? "Learning from your own task history is on."
            : "Learning from your task history is off.",
        );
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 401) {
          expireSession();
          return;
        }
        setLearningError("Tally could not save that choice. Please try again.");
      })
      .finally(() => setLearningBusy(false));
  }

  function handleDeleteLearning() {
    if (!user || learningBusy) return;
    const accountId = user.id;

    setLearningBusy(true);
    setLearningError("");
    deleteLearningData()
      .then((snapshot) => {
        setLearning(snapshot);
        setUser((current) =>
          current && current.id === accountId
            ? {
                ...current,
                learningConsent: false,
                learningDecidedAt: snapshot.decidedAt,
              }
            : current,
        );
        announce("Saved learning data was deleted.");
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 401) {
          expireSession();
          return;
        }
        setLearningError("Tally could not delete the learning data just now.");
      })
      .finally(() => setLearningBusy(false));
  }

  function handleExportLearning() {
    if (!user || !learning?.personal) return;

    const exportPayload = {
      generatedAt: new Date().toISOString(),
      username: user.username,
      profile: learning.personal,
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(exportPayload, null, 2)], {
        type: "application/json",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `tally-learning-${user.username}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    announce("Your learning data was downloaded.");
  }

  function applyForecastSuggestion(
    taskId: string,
    suggestion: ForecastSuggestion,
  ) {
    const task = tasks.find((entry) => entry.id === taskId);
    if (!task) return;

    const draft: TaskDraft = {
      text: task.text,
      description: task.description,
      deadline:
        suggestion.kind === "date" ? suggestion.deadline : task.deadline,
      timing: task.timing,
      repeat: task.repeat,
      priority:
        suggestion.kind === "priority" ? suggestion.priority : task.priority,
      category: task.category,
    };

    handleUpdate(taskId, draft);
    setShiftNotice(null);
    announce(
      suggestion.kind === "date"
        ? "Date updated to a more realistic one."
        : "Priority updated to a better match.",
    );
  }

  function handleSharingError(error: unknown) {
    if (error instanceof ApiError && error.status === 401) {
      expireSession();
      return;
    }
    setSharingNotice(sharingErrorNotice(error));
  }

  async function loadSharedData() {
    if (!user) return;
    try {
      const [people, requests] = await Promise.all([
        fetchContacts(),
        fetchSharedTasks(),
      ]);
      setContacts(people);
      setSharedRequests(requests);
      setSharingNotice("");
    } catch (error) {
      handleSharingError(error);
    }
  }

  async function reloadCurrentData() {
    if (!user || !ready || dataKey !== spaceKey) return;
    try {
      const data = await fetchData(activeSpaceId);
      setTasks(data.tasks);
      setHistory(data.history);
      setCustomCategories(data.categories ?? []);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) expireSession();
    }
  }

  function mergeSharedInfo(id: string, shared: SharedTaskInfo | null) {
    setTasks((current) =>
      current.map((entry) =>
        entry.id === id ? { ...entry, shared: shared ?? entry.shared } : entry,
      ),
    );
  }

  function clearSharedInfo(id: string) {
    setTasks((current) =>
      current.map((entry) =>
        entry.id === id ? { ...entry, shared: null } : entry,
      ),
    );
  }

  async function handleLogout() {
    if (signingOut) return;
    setSigningOut(true);

    if (ready && dataKey === spaceKey) {
      try {
        await saveData(
          { tasks, history, categories: customCategories },
          activeSpaceId,
        );
      } catch {
        // The server may already be gone; signing out should still work.
      }
    }

    try {
      await logout();
    } catch {
      // Clear the local session even if the request fails.
    }

    setUser(null);
    setTasks([]);
    setHistory([]);
    setCustomCategories([]);
    setReady(false);
    setDataKey(null);
    setStorageError(false);
    setSpaces([]);
    setActiveSpaceId(null);
    setSpaceDialog(null);
    setSpaceNotice("");
    setSharingNotice("");
    setContacts([]);
    setSharedRequests({ incoming: [], outgoing: [] });
    setProfileOpen(false);
    setSharedDelete(null);
    setAssigneeValue("");
    setShareValue("");
    setShareRecipients([]);
    clearAnnouncement();
    resetSection();
    setAuthNotice("");
    setSigningOut(false);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const text = inputValue.trim().replace(/\s+/g, " ");
    if (!text) {
      setInputError(true);
      inputRef.current?.focus();
      return;
    }

    const deadline = normalizeDeadline(deadlineValue);
    if (repeatValue && !deadline) {
      setRepeatError(true);
      setDetailsOpen(true);
      return;
    }
    const repeat = deadline ? repeatValue : null;

    const now = Date.now();
    const baseForecast = scoreDraftShiftRisk(
      { deadline, priority: priorityValue, repeat },
      now,
    );
    const forecast = baseForecast.risk
      ? personalizeShiftRisk(
          baseForecast.risk,
          {
            leadDays: baseForecast.leadDays,
            deadline,
            priority: priorityValue,
            category: categoryValue,
            repeat,
            timing: timingValue,
            text,
            description: descriptionValue.trim(),
            now,
          },
          personalLearning,
          sharedLearning,
        )
      : null;
    const recipients = activeSpace
      ? []
      : mergeRecipients(shareRecipients, shareValue);
    const isSharing = recipients.length > 0;
    const assignee = isSpaceOwner
      ? (activeSpace?.members.find((member) => member.id === assigneeValue) ??
        null)
      : null;
    const activity: TaskActivity[] = [
      createActivity({
        type: "created",
        progress: 0,
        message: "Task created",
        createdAt: now,
        userId: user?.id ?? null,
        username: user?.username ?? null,
      }),
    ];

    if (assignee) {
      activity.push(
        createActivity({
          type: "assigned",
          progress: 0,
          message: `Assigned to @${assignee.username}`,
          createdAt: now,
          userId: user?.id ?? null,
          username: user?.username ?? null,
        }),
      );
    }

    const task: Task = {
      id: createId(),
      text: text.slice(0, 120),
      description: descriptionValue.trim().slice(0, 600),
      deadline,
      timing: timingValue,
      repeat,
      priority: priorityValue,
      category: categoryValue,
      originalDeadline: deadline,
      shiftDays: 0,
      shiftCount: 0,
      progress: 0,
      progressNotes: [],
      activity,
      completed: false,
      createdAt: now,
      completedAt: null,
      createdBy: user?.id ?? null,
      createdByName: user?.username ?? null,
      assignedTo: assignee?.id ?? null,
      assignedToName: assignee?.username ?? null,
      shared: isSharing && user
        ? {
            requestId: null,
            requestIds: [],
            ownerId: user.id,
            ownerName: user.username,
            role: "owner",
            status: "pending",
            people: [],
          }
        : null,
    };

    setTasks((current) => [task, ...current]);
    setFilter("all");
    setInputValue("");
    setDescriptionValue("");
    setDeadlineValue("");
    setTimingValue(DEFAULT_TIMING);
    setRepeatValue(null);
    setRepeatError(false);
    setPriorityValue(DEFAULT_PRIORITY);
    setCategoryValue(DEFAULT_CATEGORY);
    setAssigneeValue("");
    setShareValue("");
    setShareRecipients([]);
    setSaveContact(true);
    setDetailsOpen(false);
    setInputError(false);
    setShiftNotice(
      forecast && baseForecast.leadDays !== null && deadline
        ? {
            taskId: task.id,
            text: task.text,
            risk: forecast.risk,
            leadDays: baseForecast.leadDays,
            deadline,
            shiftDays: forecast.shiftDays,
            suggestions: forecast.suggestions,
          }
        : null,
    );

    if (isSharing && user) {
      void createSharedTask({
        identifiers: recipients,
        task,
        saveContact,
      })
        .then((created) => {
          const names = created.map((entry) => `@${entry.recipient.username}`);
          mergeSharedInfo(task.id, {
            requestId: created[0]?.id ?? null,
            requestIds: created.map((entry) => entry.id),
            ownerId: user.id,
            ownerName: user.username,
            role: "owner",
            status: "pending",
            people: created.map((entry) => ({
              id: entry.recipient.id,
              username: entry.recipient.username,
              email: entry.recipient.email || null,
              accepted: false,
              declined: false,
              completed: false,
              completedAt: null,
            })),
          });
          void loadSharedData();
          announce(
            names.length === 1
              ? `Shared “${task.text}” with ${names[0]}. Waiting for them to accept.`
              : `Shared “${task.text}” with ${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}. Waiting for them to accept.`,
          );
        })
        .catch((error: unknown) => {
          clearSharedInfo(task.id);
          handleSharingError(error);
        });
    } else {
      announce(`Task added: ${task.text}`);
    }

    inputRef.current?.focus();
  }

  function commitShareDraft() {
    const next = mergeRecipients(shareRecipients, shareValue);
    setShareRecipients(next);
    setShareValue("");
  }

  function removeShareRecipient(value: string) {
    setShareRecipients((current) =>
      current.filter((entry) => entry !== value),
    );
  }

  function handleShareKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      if (shareValue.trim()) {
        event.preventDefault();
        commitShareDraft();
      }
      return;
    }
    if (event.key === "," || event.key === ";") {
      event.preventDefault();
      commitShareDraft();
      return;
    }
    if (event.key === "Backspace" && shareValue === "") {
      const last = shareRecipients[shareRecipients.length - 1];
      if (last) {
        event.preventDefault();
        removeShareRecipient(last);
      }
    }
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    setInputValue(event.target.value);
    if (inputError) setInputError(false);
  }

  function handleToggle(id: string, completed: boolean) {
    const index = visibleTasks.findIndex((task) => task.id === id);
    const task = tasks.find((entry) => entry.id === id);
    if (!task || task.completed === completed) return;

    const now = Date.now();
    const completedAt = completed ? now : null;
    const wasRecentCompletion = task.completed && isRecentlyCompleted(task, now);
    const event = createActivity({
      type: completed ? "completed" : "reopened",
      progress: completed ? 100 : 0,
      message: completed ? "Completed the task" : "Reopened the task",
      createdAt: now,
      userId: user?.id ?? null,
      username: user?.username ?? null,
    });
    const activity = appendActivity(task.activity, event);

    setTasks((current) =>
      current.map((entry) =>
        entry.id === id
          ? {
              ...entry,
              completed,
              completedAt,
              progress: completed ? 100 : 0,
              activity,
            }
          : entry,
      ),
    );

    if (completed && completedAt !== null) {
      const entry: HistoryEntry = {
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
        userId: user?.id ?? null,
        username: user?.username ?? null,
        createdBy: task.createdBy,
        createdByName: task.createdByName,
        assignedTo: task.assignedTo,
        assignedToName: task.assignedToName,
        shared: task.shared ?? null,
      };
      setHistory((current) => [entry, ...current].slice(0, MAX_HISTORY));
    } else if (task.completedAt !== null) {
      // Undoing a completion (or deliberately reopening it later) removes the
      // matching history entry, so an accidental tick leaves no false record.
      setHistory((current) =>
        current.filter(
          (entry) =>
            !(
              entry.outcome === "completed" &&
              entry.taskId === task.id &&
              entry.completedAt === task.completedAt
            ),
        ),
      );
    }

    if (task.shared?.status === "active" && task.shared.requestId) {
      void updateSharedCompletion(task.shared.requestId, completed, completedAt)
        .then((shared) => mergeSharedInfo(id, shared))
        .catch((error: unknown) => handleSharingError(error));
    }

    pendingFocusRef.current = {
      id,
      index: Math.max(index, 0),
    };

    announce(
      completed
        ? `Completed: ${task.text}. Undo within 15 seconds if this was a mistake.`
        : wasRecentCompletion
          ? `Completion undone: ${task.text}`
          : `Reopened: ${task.text}`,
    );
  }

  function applyProgressUpdate(task: Task, nextProgress: number, note: string) {
    const requested = Math.max(0, Math.min(100, Math.round(nextProgress)));
    // Saved progress only moves forward. Reopening the task is the deliberate reset.
    const progress = Math.max(task.progress, requested);
    const completed = progress === 100;
    const now = Date.now();
    const completedAt = completed
      ? (task.completed ? task.completedAt : now)
      : null;
    const noteText = note.trim().slice(0, 500);
    const progressChanged =
      progress !== task.progress || completed !== task.completed;

    if (!progressChanged && !noteText) return;

    const events: TaskActivity[] = [];

    if (completed && !task.completed) {
      events.push(
        createActivity({
          type: "completed",
          progress: 100,
          message: "Completed the task",
          createdAt: now,
          userId: user?.id ?? null,
          username: user?.username ?? null,
        }),
      );
    } else if (!completed && task.completed) {
      events.push(
        createActivity({
          type: "reopened",
          progress,
          message: `Reopened at ${progress}%`,
          createdAt: now,
          userId: user?.id ?? null,
          username: user?.username ?? null,
        }),
      );
    } else if (progressChanged) {
      events.push(
        createActivity({
          type: "progress",
          progress,
          message: `Progress updated to ${progress}%`,
          createdAt: now,
          userId: user?.id ?? null,
          username: user?.username ?? null,
        }),
      );
    }

    const noteEntry: ProgressNote | null = noteText
      ? {
          id: createId(),
          progress,
          note: noteText,
          createdAt: now,
          userId: user?.id ?? null,
          username: user?.username ?? null,
        }
      : null;

    if (noteText) {
      events.push(
        createActivity({
          type: "note",
          progress,
          message: noteText,
          createdAt: now,
          userId: user?.id ?? null,
          username: user?.username ?? null,
        }),
      );
    }

    const activity = events.reduce(
      (current, event) => appendActivity(current, event),
      task.activity,
    );

    setTasks((current) =>
      current.map((entry) =>
        entry.id === task.id
          ? {
              ...entry,
              progress,
              completed,
              completedAt,
              activity,
              progressNotes: noteEntry
                ? [noteEntry, ...entry.progressNotes].slice(
                    0,
                    MAX_PROGRESS_NOTES,
                  )
                : entry.progressNotes,
            }
          : entry,
      ),
    );

    if (
      task.shared?.status === "active" &&
      task.shared.requestId &&
      completed !== task.completed
    ) {
      void updateSharedCompletion(task.shared.requestId, completed, completedAt)
        .then((shared) => mergeSharedInfo(task.id, shared))
        .catch((error: unknown) => handleSharingError(error));
    }

    if (completed && !task.completed) {
      const historyEntry: HistoryEntry = {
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
        completedAt: now,
        userId: user?.id ?? null,
        username: user?.username ?? null,
        createdBy: task.createdBy,
        createdByName: task.createdByName,
        assignedTo: task.assignedTo,
        assignedToName: task.assignedToName,
        shared: task.shared ?? null,
      };
      setHistory((current) =>
        [historyEntry, ...current].slice(0, MAX_HISTORY),
      );
      announce(`Completed and saved to history: ${task.text}`);
    } else if (!completed && task.completed) {
      announce(`Marked incomplete: ${task.text}`);
    } else if (noteEntry) {
      announce(`Progress note added at ${progress}%: ${task.text}`);
    } else {
      announce(`Progress updated to ${progress}%: ${task.text}`);
    }
  }

  function handleProgress(id: string, value: number) {
    const task = tasks.find((entry) => entry.id === id);
    if (!task) return;

    applyProgressUpdate(task, value, "");
  }

  function handleLogProgress(id: string, progress: number, note: string) {
    const task = tasks.find((entry) => entry.id === id);
    if (!task) return;

    applyProgressUpdate(task, progress, note);
  }

  function handleUpdate(
    id: string,
    draft: TaskDraft,
    scope: SharedEditScope = "mine",
  ) {
    const task = tasks.find((entry) => entry.id === id);
    if (!task) return;

    const changes: string[] = [];
    if (draft.text !== task.text) changes.push("title");
    if (draft.description !== task.description) changes.push("description");
    if (
      (draft.deadline ?? null) !== (task.deadline ?? null) ||
      draft.timing !== task.timing
    ) {
      changes.push(
        draft.timing === "scheduled" ? "scheduled time" : "deadline",
      );
    }
    if (draft.priority !== task.priority) changes.push("priority");
    if (draft.category !== task.category) changes.push("category");
    if (
      (draft.repeat?.every ?? null) !== (task.repeat?.every ?? null) ||
      (draft.repeat?.unit ?? null) !== (task.repeat?.unit ?? null)
    ) {
      changes.push("repeat schedule");
    }

    // A repeat needs a time to anchor its next occurrence.
    const repeat = draft.deadline ? draft.repeat : null;

    const deadlineChanged =
      (draft.deadline ?? null) !== (task.deadline ?? null);
    const moveDays = deadlineChanged
      ? calendarDayDifference(task.deadline, draft.deadline)
      : null;
    const shiftDays =
      task.shiftDays + (moveDays !== null && moveDays > 0 ? moveDays : 0);
    const shiftCount =
      task.shiftCount +
      (deadlineChanged && task.deadline && draft.deadline ? 1 : 0);
    const originalDeadline =
      task.originalDeadline ?? (deadlineChanged ? draft.deadline : task.deadline);

    const event = createActivity({
      type: "edited",
      progress: task.progress,
      message:
        changes.length > 0
          ? `Updated the ${changes.join(", ")}`
          : "Saved task details",
      userId: user?.id ?? null,
      username: user?.username ?? null,
    });

    setTasks((current) =>
      current.map((entry) =>
        entry.id === id
          ? {
              ...entry,
              ...draft,
              originalDeadline,
              shiftDays,
              shiftCount,
              repeat,
              activity: appendActivity(entry.activity, event),
            }
          : entry,
      ),
    );
    announce(`Updated: ${draft.text}`);

    if (
      task.shared?.status === "active" &&
      task.shared.requestId &&
      scope === "both"
    ) {
      void updateSharedDetails(
        task.shared.requestId,
        { ...draft, repeat },
        scope,
      )
        .then((shared) => mergeSharedInfo(id, shared))
        .catch((error: unknown) => handleSharingError(error));
    }
  }

  function handleAssign(id: string, memberId: string | null) {
    if (!activeSpace || !isSpaceOwner) return;

    const task = tasks.find((entry) => entry.id === id);
    if (!task) return;

    const member = memberId
      ? (activeSpace.members.find((entry) => entry.id === memberId) ?? null)
      : null;
    if (memberId && !member) return;

    const message = member
      ? `Assigned to @${member.username}`
      : "Removed the assignee";
    const event = createActivity({
      type: "assigned",
      progress: task.progress,
      message,
      userId: user?.id ?? null,
      username: user?.username ?? null,
    });

    setTasks((current) =>
      current.map((entry) =>
        entry.id === id
          ? {
              ...entry,
              assignedTo: member?.id ?? null,
              assignedToName: member?.username ?? null,
              activity: appendActivity(entry.activity, event),
            }
          : entry,
      ),
    );
    announce(`${message}: ${task.text}`);
  }

  function handleDelete(id: string) {
    const index = visibleTasks.findIndex((task) => task.id === id);
    const task = tasks.find((entry) => entry.id === id);
    if (!task) return;

    if (task.shared?.requestId) {
      const names = (task.shared.people ?? [])
        .filter((person) => person.id !== user?.id)
        .map((person) => person.username)
        .filter(Boolean);
      setSharedDelete({
        requestId: task.shared.requestId,
        taskId: id,
        taskText: task.text,
        otherNames: names.length > 0 ? names : [task.shared.ownerName],
        canRemoveBoth: task.shared.role === "owner",
        source: "task",
      });
      return;
    }

    setTasks((current) => current.filter((entry) => entry.id !== id));
    pendingFocusRef.current = { index: Math.max(index, 0) };
    announce(`Deleted: ${task.text}`);
  }

  function requestSharedDelete(request: SharedTaskRequest) {
    const groupNames = sharedRequests.outgoing
      .filter((entry) => entry.task.id === request.task.id)
      .map((entry) => entry.recipient.username)
      .filter(Boolean);
    const otherNames =
      groupNames.length > 0
        ? [...new Set(groupNames)]
        : [request.recipient.username];
    setSharedDelete({
      requestId: request.id,
      taskId: null,
      taskText: request.task.text,
      otherNames,
      canRemoveBoth: true,
      source: "shared",
    });
  }

  async function confirmSharedDelete(
    scope: SharedDeleteScope,
  ): Promise<boolean> {
    const pending = sharedDelete;
    if (!pending) return false;

    try {
      await deleteSharedTask(pending.requestId, scope);

      if (pending.source === "task" && pending.taskId) {
        const index = visibleTasks.findIndex(
          (task) => task.id === pending.taskId,
        );
        setTasks((current) =>
          current.filter((entry) => entry.id !== pending.taskId),
        );
        pendingFocusRef.current = { index: Math.max(index, 0) };
        announce(`Deleted: ${pending.taskText}`);
      } else {
        void reloadCurrentData();
        announce(`Removed shared task: ${pending.taskText}`);
      }

      void loadSharedData();
      return true;
    } catch (error) {
      handleSharingError(error);
      return false;
    }
  }

  function handleClearCompleted() {
    if (completedCount === 0) return;

    setTasks((current) => current.filter((task) => !task.completed));
    pendingFocusRef.current = "input";
    announce(
      `Cleared ${completedCount} completed ${
        completedCount === 1 ? "task" : "tasks"
      }`,
    );
  }

  function handleClearHistory() {
    const removed = history.length;
    setHistory([]);
    announce(
      `History cleared: ${removed} ${
        removed === 1 ? "completion" : "completions"
      } removed`,
    );
  }

  const listName = activeSpace ? activeSpace.name : "My tasks";
  const showListSwitcher =
    section === "dashboard" || section === "tasks" || section === "history";

  const pageCopy = (() => {
    switch (section) {
      case "tasks":
        return {
          eyebrow: `Tasks · ${listName}`,
          title: "What's on your mind?",
          subtitle: activeSpace
            ? `Shared with ${activeSpace.members.length} ${
                activeSpace.members.length === 1 ? "person" : "people"
              } in ${activeSpace.name}. Add a task and keep it moving.`
            : "Capture it now. Finish it when you're ready. Your personal list stays private.",
        };
      case "history":
        return {
          eyebrow: `History · ${listName}`,
          title: "Past work",
          subtitle: `Every task you finish in ${listName}, and every repeat that passes, is saved here with its full trail.`,
        };
      case "teams":
        return {
          eyebrow: "Teams",
          title: "Shared lists",
          subtitle:
            "Create a list for shared work, invite people, and keep every team in one place.",
        };
      case "people":
        return {
          eyebrow: "People",
          title: "Your people",
          subtitle:
            "Saved people and the personal tasks you share with them, separate from your team lists.",
        };
      case "dashboard":
      default:
        return {
          eyebrow: `Dashboard · ${listName}`,
          title: user ? `Welcome back, @${user.username}` : "Welcome back",
          subtitle: !ready
            ? "Loading your overview…"
            : tasks.length === 0
              ? `A quiet start for ${listName}. Add a task whenever you're ready.`
              : `${activeCount} open ${
                  activeCount === 1 ? "task" : "tasks"
                } · ${completedCount} finished in ${listName}.`,
        };
    }
  })();

  if (!authChecked) {
    return (
      <>
        <div className="backdrop" aria-hidden="true">
          <span className="orb orb--peach" />
          <span className="orb orb--sage" />
          <span className="orb orb--sand" />
        </div>

        <main className="app app--auth">
          <header className="auth__brand">
            <span className="brand__mark" aria-hidden="true">
              <CheckIcon />
            </span>
            <span className="brand__name">Tally</span>
          </header>
          <p className="auth__loading" role="status">
            Loading Tally…
          </p>
        </main>
      </>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        notice={authNotice}
        theme={theme}
        onThemeChange={handleThemeChange}
        onAuthenticated={(nextUser) => {
          setAuthNotice("");
          clearAnnouncement();
          setUser(nextUser);
          setTheme(nextUser.theme);
          cacheTheme(nextUser.theme);
          applyTheme(nextUser.theme);
        }}
      />
    );
  }

  const managedSpace =
    spaceDialog?.mode === "manage"
      ? (spaces.find((space) => space.id === spaceDialog.spaceId) ?? null)
      : null;

  const pageActions =
    section === "teams" ? (
      <button
        className="btn-add page-head__new"
        type="button"
        onClick={() => setSpaceDialog({ mode: "create" })}
      >
        <PlusIcon />
        New shared list
      </button>
    ) : undefined;

  return (
    <>
      <div className="backdrop" aria-hidden="true">
        <span className="orb orb--peach" />
        <span className="orb orb--sage" />
        <span className="orb orb--sand" />
      </div>

      <main className="app app--workspace">
        <header className="app__header">
          <div className="brand">
            <span className="brand__mark" aria-hidden="true">
              <CheckIcon />
            </span>
            <span className="brand__name">Tally</span>
          </div>

          <div className="header__actions">
            <p className="today">{today}</p>
            <ThemeSwitch value={theme} onChange={handleThemeChange} />
            <button
              className="account account--button"
              type="button"
              title={`Your profile — signed in as @${user.username} (${user.email})`}
              aria-haspopup="dialog"
              aria-expanded={profileOpen}
              aria-label={`Open profile for @${user.username}`}
              onClick={() => setProfileOpen(true)}
            >
              <span className="account__avatar" aria-hidden="true">
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  user.username.charAt(0).toUpperCase()
                )}
              </span>
              <span className="account__email">@{user.username}</span>
            </button>
            <button
              className="logout-btn"
              type="button"
              onClick={handleLogout}
              disabled={signingOut}
              aria-label={`Sign out @${user.username}`}
              title="Sign out"
            >
              <LogoutIcon />
            </button>
          </div>
        </header>

        <div className="app-shell">
          <aside className="app-nav">
            <nav className="section-nav" aria-label="Sections">
              {(["Workspace", "Connect"] as const).map((group) => (
                <div className="section-nav__group" key={group}>
                  <p className="section-nav__label">{group}</p>
                  {sectionNav
                    .filter((item) => item.group === group)
                    .map(({ key, label, Icon }) => {
                      const badge =
                        key === "history"
                          ? history.length > 0
                            ? historyBadge
                            : null
                          : key === "people"
                            ? pendingSharedCount > 0
                              ? String(pendingSharedCount)
                              : null
                            : key === "teams"
                              ? teamRequestCount > 0
                                ? String(teamRequestCount)
                                : null
                              : null;

                      return (
                        <button
                          className={`section-link${
                            section === key ? " is-active" : ""
                          }`}
                          key={key}
                          type="button"
                          aria-current={section === key ? "page" : undefined}
                          onClick={() => navigate(key)}
                        >
                          <Icon />
                          <span className="section-link__label">{label}</span>
                          {badge && (
                            <span className="section-link__count">{badge}</span>
                          )}
                        </button>
                      );
                    })}
                </div>
              ))}
            </nav>

            <div className="app-nav__foot">
              <p className="app-nav__foot-label">Working list</p>
              <p className="app-nav__foot-name">{listName}</p>
              <button
                className="app-nav__new"
                type="button"
                onClick={() => setSpaceDialog({ mode: "create" })}
              >
                <PlusIcon />
                New shared list
              </button>
            </div>
          </aside>

          <div className="workspace__main app-main">
            {spaceNotice && (
              <p className="space-notice" role="status">
                {spaceNotice}
              </p>
            )}

            {storageError && (
              <p className="storage-note" role="alert">
                Can&apos;t reach the local data server, so changes may not be
                saved. Make sure <code>npm run dev</code> is running.
              </p>
            )}

            {sharingNotice && (
              <p className="storage-note" role="alert">
                {sharingNotice}
              </p>
            )}

            <PageHeader
              eyebrow={pageCopy.eyebrow}
              title={pageCopy.title}
              subtitle={pageCopy.subtitle}
              actions={pageActions}
              spaces={showListSwitcher ? spaces : undefined}
              activeSpaceId={activeSpaceId}
              onSelectSpace={showListSwitcher ? selectSpace : undefined}
              onManageSpace={
                showListSwitcher && activeSpaceId
                  ? () => openManageSpace(activeSpaceId)
                  : undefined
              }
            />

            {section === "dashboard" && (
              <DashboardView
                tasks={tasks}
                history={history}
                space={activeSpace}
                spaces={spaces}
                contacts={contacts}
                currentUserId={user.id}
                ready={ready}
                onOpenTasks={() => navigate("tasks")}
                onOpenHistory={() => navigate("history")}
                onOpenTeams={() => navigate("teams")}
                onOpenPeople={() => navigate("people")}
                onToggle={handleToggle}
              />
            )}

            {section === "tasks" && (
              <div className="task-page">
                <section className="composer" aria-label="Add a task">
                  <form
                    className={`composer__form${inputError ? " is-invalid" : ""}`}
                    onSubmit={handleSubmit}
                    noValidate
                  >
                    <div className="composer__row">
                      <span className="composer__icon" aria-hidden="true">
                        <PlusIcon />
                      </span>
                      <label className="sr-only" htmlFor="taskInput">
                        Add a new task
                      </label>
                      <input
                        ref={inputRef}
                        className="composer__input"
                        id="taskInput"
                        name="task"
                        type="text"
                        placeholder={
                          activeSpace
                            ? `Add a task to ${activeSpace.name}…`
                            : "Add a task…"
                        }
                        autoComplete="off"
                        maxLength={120}
                        enterKeyHint="done"
                        value={inputValue}
                        onChange={handleInputChange}
                        aria-invalid={inputError}
                        aria-describedby={inputError ? "formError" : undefined}
                      />
                      <button
                        className="details-toggle"
                        type="button"
                        aria-expanded={detailsOpen}
                        aria-controls="composerDetails"
                        onClick={() => setDetailsOpen((open) => !open)}
                      >
                        <ChevronDownIcon />
                        Details
                      </button>
                      <button className="btn-add" type="submit">
                        Add task
                      </button>
                    </div>

                    {detailsOpen && (
                      <div
                        className={`composer__details${
                          activeSpace && isSpaceOwner ? " has-assignee" : ""
                        }`}
                        id="composerDetails"
                      >
                        <label className="field">
                          <span className="field__label">Description</span>
                          <textarea
                            className="field__input field__textarea"
                            rows={2}
                            value={descriptionValue}
                            onChange={(event) =>
                              setDescriptionValue(event.target.value)
                            }
                            maxLength={600}
                            placeholder="Add notes, links, or details…"
                          />
                        </label>

                        <div className="field field--timing">
                          <span className="field__label">When</span>
                          <div
                            className="timing-toggle"
                            role="group"
                            aria-label="Task timing"
                          >
                            <button
                              className={`timing-toggle__btn${
                                timingValue === "deadline" ? " is-active" : ""
                              }`}
                              type="button"
                              aria-pressed={timingValue === "deadline"}
                              onClick={() => setTimingValue("deadline")}
                            >
                              Due by
                            </button>
                            <button
                              className={`timing-toggle__btn${
                                timingValue === "scheduled" ? " is-active" : ""
                              }`}
                              type="button"
                              aria-pressed={timingValue === "scheduled"}
                              onClick={() => setTimingValue("scheduled")}
                            >
                              Do at
                            </button>
                          </div>
                          <input
                            className="field__input"
                            type="datetime-local"
                            step={60}
                            value={deadlineValue}
                            onChange={(event) => {
                              setDeadlineValue(event.target.value);
                              if (repeatError) setRepeatError(false);
                            }}
                            aria-label={
                              timingValue === "deadline"
                                ? "Deadline"
                                : "Time to do the task"
                            }
                          />
                          <span className="field__hint">
                            {timingValue === "deadline"
                              ? "Finish it by this moment."
                              : "Meant for this moment, not before it."}
                          </span>
                        </div>

                        <div className="field field--repeat">
                          <span className="field__label">Repeat</span>
                          <label className="repeat-toggle">
                            <input
                              type="checkbox"
                              checked={repeatValue !== null}
                              onChange={(event) => {
                                setRepeatError(false);
                                setRepeatValue(
                                  event.target.checked
                                    ? { every: 1, unit: "day" }
                                    : null,
                                );
                              }}
                            />
                            <span className="repeat-toggle__text">
                              {repeatValue
                                ? describeRepeat(repeatValue)
                                : "Does not repeat"}
                            </span>
                          </label>
                          {repeatValue && (
                            <div className="repeat-config">
                              <span className="repeat-config__prefix">
                                Every
                              </span>
                              <input
                                className="field__input repeat-config__count"
                                type="number"
                                min={MIN_REPEAT_EVERY}
                                max={MAX_REPEAT_EVERY}
                                value={repeatValue.every}
                                onChange={(event) => {
                                  const next = Number(event.target.value);
                                  const every = Number.isFinite(next)
                                    ? Math.min(
                                        MAX_REPEAT_EVERY,
                                        Math.max(
                                          MIN_REPEAT_EVERY,
                                          Math.round(next),
                                        ),
                                      )
                                    : MIN_REPEAT_EVERY;
                                  setRepeatValue((current) =>
                                    current ? { ...current, every } : current,
                                  );
                                }}
                                aria-label="Repeat interval"
                              />
                              <select
                                className="field__input repeat-config__unit"
                                value={repeatValue.unit}
                                onChange={(event) =>
                                  setRepeatValue((current) =>
                                    current
                                      ? {
                                          ...current,
                                          unit: event.target.value as RepeatUnit,
                                        }
                                      : current,
                                  )
                                }
                                aria-label="Repeat unit"
                              >
                                {REPEAT_UNITS.map((unit) => (
                                  <option key={unit} value={unit}>
                                    {REPEAT_UNIT_LABELS[unit]}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                          <span className="field__hint">
                            {repeatValue
                              ? deadlineValue
                                ? `Comes back ${describeRepeat(
                                    repeatValue,
                                  ).toLowerCase()}. The old occurrence moves to history when the next one begins.`
                                : "Add a date and time so the repeat knows when to start."
                              : "For everyday tasks like school or work, or cutting nails every 7 days."}
                          </span>
                          {repeatError && (
                            <span className="field__error" role="alert">
                              Pick a date and time for the repeat.
                            </span>
                          )}
                        </div>

                        <label className="field field--priority">
                          <span className="field__label">Priority</span>
                          <select
                            className="field__input"
                            value={priorityValue ?? ""}
                            onChange={(event) =>
                              setPriorityValue(parsePriority(event.target.value))
                            }
                          >
                            <option value="">{NO_PRIORITY_LABEL}</option>
                            {PRIORITIES.map((priority) => (
                              <option key={priority} value={priority}>
                                {PRIORITY_LABELS[priority]}
                              </option>
                            ))}
                          </select>
                        </label>

                        <CategorySelect
                          value={categoryValue}
                          categories={categoryOptions}
                          onChange={setCategoryValue}
                          onCreate={handleCreateCategory}
                        />

                        <ShiftRiskHint
                          risk={composerForecast.risk}
                          leadDays={composerForecast.leadDays}
                          deadline={deadlineValue || null}
                          shiftDaysOverride={
                            composerForecast.personalized?.shiftDays ?? undefined
                          }
                          suggestions={
                            composerForecast.personalized?.suggestions ?? []
                          }
                          onSuggestion={(suggestion) => {
                            if (suggestion.kind === "date") {
                              setDeadlineValue(suggestion.deadline);
                            } else {
                              setPriorityValue(suggestion.priority);
                            }
                            announce(suggestion.detail);
                          }}
                        />

                        {!activeSpace && (
                          <div className="field field--share">
                            <label
                              className="field__label"
                              htmlFor="shareIdentifier"
                            >
                              Share with
                            </label>

                            {shareRecipients.length > 0 && (
                              <ul
                                className="share-chips"
                                aria-label="People you are sharing with"
                              >
                                {shareRecipients.map((recipient) => (
                                  <li className="share-chip" key={recipient}>
                                    <span>@{recipient}</span>
                                    <button
                                      className="share-chip__remove"
                                      type="button"
                                      aria-label={`Remove @${recipient}`}
                                      onClick={() =>
                                        removeShareRecipient(recipient)
                                      }
                                    >
                                      <CloseIcon />
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            )}

                            <input
                              className="field__input"
                              id="shareIdentifier"
                              type="text"
                              list="savedPeople"
                              value={shareValue}
                              onChange={(event) =>
                                setShareValue(event.target.value)
                              }
                              onKeyDown={handleShareKeyDown}
                              onBlur={commitShareDraft}
                              maxLength={254}
                              placeholder={
                                shareRecipients.length > 0
                                  ? "Add another person"
                                  : "Username or email"
                              }
                              autoComplete="off"
                              autoCapitalize="none"
                              spellCheck={false}
                            />
                            <datalist id="savedPeople">
                              {contacts.map((contact) => (
                                <option
                                  key={contact.id}
                                  value={contact.username}
                                  label={contact.email || undefined}
                                />
                              ))}
                            </datalist>

                            {contacts.some(
                              (contact) =>
                                !shareRecipients.some(
                                  (recipient) =>
                                    recipient.toLowerCase() ===
                                      contact.username.toLowerCase() ||
                                    (contact.email !== "" &&
                                      recipient.toLowerCase() ===
                                        contact.email.toLowerCase()),
                                ),
                            ) && (
                              <div
                                className="share-quick"
                                aria-label="People you have shared with before"
                              >
                                <span className="share-quick__label">
                                  Recent
                                </span>
                                {contacts
                                  .filter(
                                    (contact) =>
                                      !shareRecipients.some(
                                        (recipient) =>
                                          recipient.toLowerCase() ===
                                            contact.username.toLowerCase() ||
                                          (contact.email !== "" &&
                                            recipient.toLowerCase() ===
                                              contact.email.toLowerCase()),
                                      ),
                                  )
                                  .slice(0, 6)
                                  .map((contact) => (
                                    <button
                                      className="share-quick__person"
                                      key={contact.id}
                                      type="button"
                                      onClick={() =>
                                        setShareRecipients((current) =>
                                          mergeRecipients(
                                            current,
                                            contact.username,
                                          ),
                                        )
                                      }
                                    >
                                      @{contact.username}
                                    </button>
                                  ))}
                              </div>
                            )}

                            <p className="field__hint">
                              Press Enter or comma to add each person. You can
                              share with several people at once.
                            </p>

                            <label className="field__check">
                              <input
                                type="checkbox"
                                checked={saveContact}
                                onChange={(event) =>
                                  setSaveContact(event.target.checked)
                                }
                              />
                              Save to people
                            </label>
                          </div>
                        )}

                        {activeSpace && isSpaceOwner && (
                          <label className="field field--assignee">
                            <span className="field__label">Assign to</span>
                            <select
                              className="field__input"
                              value={assigneeValue}
                              onChange={(event) =>
                                setAssigneeValue(event.target.value)
                              }
                            >
                              <option value="">Unassigned</option>
                              {activeSpace.members.map((member) => (
                                <option key={member.id} value={member.id}>
                                  @{member.username}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>
                    )}
                  </form>
                  {inputError && (
                    <p className="form-error" id="formError" role="alert">
                      Please write a task first.
                    </p>
                  )}
                </section>

                {shiftNotice && shiftNoticeVerdict && (
                  <div
                    className={`shift-notice${
                      shiftNoticeVerdict.tone === "warn"
                        ? " is-warn"
                        : " is-calm"
                    }`}
                    role="status"
                  >
                    <span className="shift-notice__icon" aria-hidden="true">
                      <UndoIcon />
                    </span>
                    <div className="shift-notice__body">
                      <p className="shift-notice__headline">
                        {shiftNoticeVerdict.headline}
                      </p>
                      <p className="shift-notice__detail">
                        “{shiftNotice.text}”
                      </p>
                      <p className="shift-notice__detail">
                        {shiftNoticeVerdict.chance} {shiftNoticeVerdict.meaning}
                      </p>
                      {shiftNoticeVerdict.shift && (
                        <p className="shift-notice__detail">
                          {shiftNoticeVerdict.shift}
                          {shiftNoticeFinish
                            ? ` A realistic finish date is ${formatForecastDate(
                                shiftNoticeFinish,
                              )}.`
                            : ""}
                        </p>
                      )}
                      {shiftNotice.suggestions.length > 0 && (
                        <div
                          className="forecast-suggestions"
                          aria-label="Suggestions based on your task history"
                        >
                          {shiftNotice.suggestions.map((suggestion) => (
                            <button
                              className="forecast-suggestion"
                              key={
                                suggestion.kind === "date"
                                  ? `date:${suggestion.deadline}`
                                  : `priority:${suggestion.priority}`
                              }
                              type="button"
                              onClick={() =>
                                applyForecastSuggestion(
                                  shiftNotice.taskId,
                                  suggestion,
                                )
                              }
                            >
                              <span className="forecast-suggestion__label">
                                {suggestion.label}
                              </span>
                              <span className="forecast-suggestion__detail">
                                {suggestion.detail}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      className="shift-notice__close"
                      type="button"
                      onClick={() => setShiftNotice(null)}
                      aria-label="Dismiss reschedule forecast"
                    >
                      <CloseIcon />
                    </button>
                  </div>
                )}

                <section className="tasks" aria-labelledby="tasksHeading">
                  <div className="tasks__toolbar">
                    <div className="filters" role="group" aria-label="Filter tasks">
                      {filterOptions.map((option) => {
                        const count =
                          option.key === "all"
                            ? allVisibleCount
                            : option.key === "overdue"
                              ? overdueCount
                              : option.key === "active"
                                ? activeCount
                                : completedCount;

                        return (
                          <button
                            key={option.key}
                            className={`filter${
                              filter === option.key ? " is-active" : ""
                            }`}
                            type="button"
                            data-filter={option.key}
                            aria-pressed={filter === option.key}
                            onClick={() => setFilter(option.key)}
                          >
                            {option.label}{" "}
                            <span className="filter__count">{count}</span>
                          </button>
                        );
                      })}
                    </div>
                    {completedCount > 0 && (
                      <button
                        className="clear-btn"
                        type="button"
                        onClick={handleClearCompleted}
                      >
                        Clear completed
                      </button>
                    )}
                  </div>

                  <h2 className="sr-only" id="tasksHeading">
                    Your tasks
                  </h2>
                  <ul className="task-list" ref={taskListRef}>
                    {visibleTasks.map((task) => (
                      <TaskItem
                        key={task.id}
                        task={task}
                        completionSecondsLeft={completionSecondsLeft(task, now)}
                        showAuthors={showAuthors}
                        categories={categoryOptions}
                        onCreateCategory={handleCreateCategory}
                        members={activeSpace?.members}
                        canAssign={showAuthors && isSpaceOwner}
                        currentUserId={user.id}
                        onAssign={handleAssign}
                        onToggle={handleToggle}
                        onProgress={handleProgress}
                        onLogProgress={handleLogProgress}
                        onUpdate={handleUpdate}
                        onDelete={handleDelete}
                      />
                    ))}
                  </ul>

                  {visibleTasks.length === 0 && (
                    <div className="empty-state">
                      <span className="empty-state__art" aria-hidden="true">
                        <svg
                          viewBox="0 0 48 48"
                          fill="none"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path
                            d="M15 10.5h18a3 3 0 0 1 3 3v24a3 3 0 0 1-3 3H15a3 3 0 0 1-3-3v-24a3 3 0 0 1 3-3Z"
                            strokeWidth="1.8"
                          />
                          <path d="M18.5 6.5h11v8h-11z" strokeWidth="1.8" />
                          <path d="m17.5 25 3.2 3.2 7-7.4" strokeWidth="2.2" />
                          <path
                            d="M17.5 34h13"
                            strokeWidth="1.8"
                            opacity=".5"
                          />
                        </svg>
                      </span>
                      <p className="empty-state__title">{emptyMessage.title}</p>
                      <p className="empty-state__text">{emptyMessage.text}</p>
                    </div>
                  )}
                </section>

                <footer className="app__footer">
                  <p className="summary">{summary}</p>
                  <p className="hint">
                    <kbd>Enter</kbd> to add a task
                  </p>
                </footer>
              </div>
            )}

            {section === "history" && (
              <HistoryDialog
                history={history}
                showAuthors={showAuthors}
                onClear={handleClearHistory}
                inline
              />
            )}

            {section === "teams" && (
              <TeamsView
                spaces={spaces}
                activeSpaceId={activeSpaceId}
                currentUserId={user.id}
                onCreate={() => setSpaceDialog({ mode: "create" })}
                onOpenTasks={(spaceId) => {
                  selectSpace(spaceId);
                  navigate("tasks");
                }}
                onManage={(spaceId) => openManageSpace(spaceId)}
              />
            )}

            {section === "people" && (
              <div className="people-grid">
                <PeopleDialog
                  inline
                  contacts={contacts}
                  onAdded={(contact) =>
                    setContacts((current) =>
                      current.some((entry) => entry.id === contact.id)
                        ? current
                        : [...current, contact],
                    )
                  }
                  onRemoved={(contactId) =>
                    setContacts((current) =>
                      current.filter((entry) => entry.id !== contactId),
                    )
                  }
                />

                <SharedTasksDialog
                  inline
                  incoming={sharedRequests.incoming}
                  outgoing={sharedRequests.outgoing}
                  onChange={() => {
                    void loadSharedData();
                    void reloadCurrentData();
                  }}
                  onRequestDelete={requestSharedDelete}
                />
              </div>
            )}

            <p className="sr-only" role="status" aria-live="polite">
              {announcement}
            </p>
          </div>
        </div>
      </main>

      {learningConsentOpen && (
        <LearningConsentDialog
          busy={learningBusy}
          error={learningError}
          onChoose={handleLearningConsent}
        />
      )}

      {profileOpen && (
        <ProfileDialog
          user={user}
          theme={theme}
          stats={{
            open: activeCount,
            done: completedCount,
            history: history.length,
            lists: spaces.length,
            people: contacts.length,
          }}
          signingOut={signingOut}
          learning={learning}
          learningBusy={learningBusy}
          learningError={learningError}
          onThemeChange={handleThemeChange}
          onLearningConsent={handleLearningConsent}
          onDeleteLearning={handleDeleteLearning}
          onExportLearning={handleExportLearning}
          onClose={() => setProfileOpen(false)}
          onSignOut={() => {
            setProfileOpen(false);
            void handleLogout();
          }}
        />
      )}

      {sharedDelete && (
        <DeleteSharedDialog
          taskText={sharedDelete.taskText}
          otherNames={sharedDelete.otherNames}
          canRemoveBoth={sharedDelete.canRemoveBoth}
          onClose={() => setSharedDelete(null)}
          onConfirm={confirmSharedDelete}
        />
      )}

      {spaceDialog?.mode === "create" && (
        <SpaceDialog
          mode="create"
          space={null}
          currentUserId={user.id}
          onClose={() => setSpaceDialog(null)}
          onCreated={handleSpaceCreated}
          onUpdated={handleSpaceUpdated}
          onRemoved={handleSpaceRemoved}
        />
      )}

      {managedSpace && (
        <SpaceDialog
          mode="manage"
          space={managedSpace}
          currentUserId={user.id}
          onClose={() => setSpaceDialog(null)}
          onCreated={handleSpaceCreated}
          onUpdated={handleSpaceUpdated}
          onRemoved={handleSpaceRemoved}
        />
      )}
    </>
  );
}
