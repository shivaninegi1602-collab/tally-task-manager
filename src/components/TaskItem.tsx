import {
  useEffect,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import {
  describeRepeat,
  describeTiming,
  formatHistoryDate,
  MAX_REPEAT_EVERY,
  MIN_REPEAT_EVERY,
  NO_CATEGORY_LABEL,
  NO_PRIORITY_LABEL,
  normalizeDeadline,
  parseCategory,
  parsePriority,
  PRIORITIES,
  PRIORITY_LABELS,
  REPEAT_UNIT_LABELS,
  REPEAT_UNITS,
  TASK_CATEGORIES,
  type RepeatUnit,
  type TaskCategory,
  type SharedEditScope,
  type Task,
  type TaskDraft,
  type TaskPriority,
  type TaskRepeat,
  type TaskTiming,
} from "../lib/storage";
import type { SpaceMember } from "../lib/api";
import {
  CalendarIcon,
  NoteIcon,
  PencilIcon,
  RepeatIcon,
  TrashIcon,
  UndoIcon,
  UsersIcon,
} from "./Icons";

interface TaskItemProps {
  task: Task;
  /** Seconds left before a finished task settles into history. */
  completionSecondsLeft?: number | null;
  showAuthors?: boolean;
  members?: SpaceMember[];
  canAssign?: boolean;
  currentUserId?: string | null;
  onAssign?: (id: string, memberId: string | null) => void;
  onToggle: (id: string, completed: boolean) => void;
  onProgress: (id: string, progress: number) => void;
  onLogProgress: (id: string, progress: number, note: string) => void;
  onUpdate: (
    id: string,
    draft: TaskDraft,
    scope?: SharedEditScope,
  ) => void;
  onDelete: (id: string) => void;
}

interface DraftState {
  text: string;
  description: string;
  deadline: string;
  timing: TaskTiming;
  repeat: TaskRepeat | null;
  priority: TaskPriority;
  category: TaskCategory;
}

export default function TaskItem({
  task,
  completionSecondsLeft = null,
  showAuthors = false,
  members = [],
  canAssign = false,
  currentUserId = null,
  onAssign,
  onToggle,
  onProgress,
  onLogProgress,
  onUpdate,
  onDelete,
}: TaskItemProps) {
  const [editing, setEditing] = useState(false);
  const [logging, setLogging] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [logProgress, setLogProgress] = useState(task.progress);
  const [logNote, setLogNote] = useState("");
  // The card slider is a free draft: it only commits through an explicit save.
  const [draftProgress, setDraftProgress] = useState<number | null>(null);
  const [draft, setDraft] = useState<DraftState>({
    text: task.text,
    description: task.description,
    deadline: task.deadline ?? "",
    timing: task.timing,
    repeat: task.repeat,
    priority: task.priority,
    category: task.category,
  });
  const [draftError, setDraftError] = useState(false);
  const [draftTimeError, setDraftTimeError] = useState(false);
  const [editScope, setEditScope] = useState<SharedEditScope>("mine");

  // Completing, reopening, or switching tasks discards an unsaved slider draft.
  useEffect(() => {
    setDraftProgress(null);
  }, [task.id, task.completed]);

  const timingInfo = describeTiming(
    task.deadline,
    task.timing,
    task.completed,
  );
  // A settled completion is archived; changing it back requires Reopen.
  const settledComplete = task.completed && completionSecondsLeft === null;
  const notes = task.progressNotes;
  const activity = task.activity;
  const latestNote = notes[0];
  const notesId = `task-notes-${task.id}`;
  const stepsId = `task-steps-${task.id}`;
  const assignedMember = members.find(
    (member) => member.id === task.assignedTo,
  );
  const assigneeName = task.assignedToName ?? assignedMember?.username ?? null;
  const sharedInfo = task.shared ?? null;
  const sharedPeople = sharedInfo?.people ?? [];
  const others = sharedPeople.filter((person) => person.id !== currentUserId);
  const declinedOthers = others.filter((person) => person.declined);
  const acceptedOthers = others.filter((person) => !person.declined);
  const doneOthers = acceptedOthers.filter((person) => person.completed);
  const todoOthers = acceptedOthers.filter((person) => !person.completed);

  function mention(people: typeof sharedPeople): string {
    const names = people.map((person) => `@${person.username}`);
    if (names.length === 0) return "";
    if (names.length === 1) return names[0];
    if (names.length === 2) return `${names[0]} and ${names[1]}`;
    return `${names.slice(0, -1).join(", ")}, and ${
      names[names.length - 1]
    }`;
  }

  let sharedLabel = "";
  if (sharedInfo && others.length > 0) {
    if (sharedInfo.status === "pending") {
      sharedLabel = `Waiting for ${mention(
        acceptedOthers.length > 0 ? acceptedOthers : others,
      )} to accept`;
    } else if (sharedInfo.status === "declined" || declinedOthers.length > 0) {
      sharedLabel = `${mention(declinedOthers)} removed their ${
        declinedOthers.length === 1 ? "copy" : "copies"
      }`;
    } else if (todoOthers.length > 0) {
      sharedLabel = `${mention(todoOthers)} still ${
        todoOthers.length === 1 ? "has" : "have"
      } this to do`;
      if (doneOthers.length > 0) {
        sharedLabel += ` · ${mention(doneOthers)} finished`;
      }
    } else if (doneOthers.length > 0) {
      sharedLabel = `${mention(doneOthers)} finished their ${
        doneOthers.length === 1 ? "copy" : "copies"
      }`;
    } else {
      sharedLabel = `Shared with ${mention(acceptedOthers)}`;
    }
  }
  // Saved progress is a floor: work already done cannot be undone with the slider.
  const cardProgress = Math.max(
    task.progress,
    draftProgress ?? task.progress,
  );
  const progressDirty =
    draftProgress !== null && cardProgress !== task.progress;
  const canSaveProgress =
    logNote.trim().length > 0 || logProgress !== task.progress;

  function saveCardProgress() {
    if (!progressDirty || draftProgress === null) return;
    onProgress(task.id, draftProgress);
    setDraftProgress(null);
  }

  function startEditing() {
    setDraft({
      text: task.text,
      description: task.description,
      deadline: task.deadline ?? "",
      timing: task.timing,
      repeat: task.repeat,
      priority: task.priority,
      category: task.category,
    });
    setDraftError(false);
    setDraftTimeError(false);
    setEditScope("mine");
    setLogging(false);
    setEditing(true);
  }

  function cancelEditing() {
    setEditing(false);
    setDraftError(false);
    setDraftTimeError(false);
  }

  function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const text = draft.text.trim().replace(/\s+/g, " ");
    if (!text) {
      setDraftError(true);
      return;
    }

    const deadline = normalizeDeadline(draft.deadline);
    if (draft.repeat && !deadline) {
      setDraftTimeError(true);
      return;
    }

    onUpdate(
      task.id,
      {
        text: text.slice(0, 120),
        description: draft.description.trim().slice(0, 600),
        deadline,
        timing: draft.timing,
        repeat: deadline ? draft.repeat : null,
        priority: draft.priority,
        category: draft.category,
      },
      sharedInfo ? editScope : undefined,
    );
    setEditing(false);
    setDraftError(false);
    setDraftTimeError(false);
  }

  function startLogging() {
    setLogProgress(draftProgress ?? task.progress);
    setLogNote("");
    setEditing(false);
    setLogging(true);
  }

  function handleLogSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (logNote.trim() || logProgress !== task.progress) {
      onLogProgress(task.id, logProgress, logNote);
    }

    setDraftProgress(null);
    setLogging(false);
    setLogNote("");
  }

  return (
    <li
      className={`task${task.completed ? " is-complete" : ""}`}
      data-id={task.id}
      data-priority={task.priority ?? undefined}
    >
      <input
        className="task__checkbox"
        type="checkbox"
        checked={task.completed}
        disabled={settledComplete}
        onChange={(event) => onToggle(task.id, event.target.checked)}
        title={
          settledComplete
            ? "Completed and saved to history. Use Reopen to restore it."
            : task.completed
              ? "Untick to undo this completion."
              : undefined
        }
        aria-label={
          settledComplete
            ? `"${task.text}" is completed. Use Reopen to restore it.`
            : task.completed
              ? `Undo completion of "${task.text}"`
              : `Mark "${task.text}" as complete`
        }
      />

      <div className="task__main">
        <div className="task__heading">
          <span className="task__text">{task.text}</span>
          <div className="task__actions">
            <button
              className="task__icon-btn task__edit"
              type="button"
              onClick={startEditing}
              aria-label={`Edit "${task.text}"`}
              aria-expanded={editing}
            >
              <PencilIcon />
            </button>
            <button
              className="task__icon-btn task__delete"
              type="button"
              onClick={() => onDelete(task.id)}
              aria-label={`Delete "${task.text}"`}
            >
              <TrashIcon />
            </button>
          </div>
        </div>

        {task.description && (
          <p className="task__description">{task.description}</p>
        )}

        <div className="task__meta">
          {task.priority && (
            <span
              className={`task__priority is-${task.priority}`}
              title={`Priority: ${PRIORITY_LABELS[task.priority]}`}
            >
              {PRIORITY_LABELS[task.priority]}
            </span>
          )}
          {task.category && (
            <span
              className="task__category"
              title={`Category: ${task.category}`}
            >
              {task.category}
            </span>
          )}
          {sharedLabel && (
            <span
              className={`task__shared is-${sharedInfo?.status ?? "pending"}${
                doneOthers.length > 0 && todoOthers.length === 0
                  ? " is-done"
                  : ""
              }`}
              title="A personal task shared with other people. Your checkbox only changes your own copy."
            >
              <UsersIcon />
              {sharedLabel}
            </span>
          )}
          {showAuthors && task.createdByName && (
            <span className="task__author">
              Added by @{task.createdByName}
            </span>
          )}
          {showAuthors &&
            (assigneeName ? (
              <span
                className={`task__assignee${
                  task.assignedTo === currentUserId ? " is-you" : ""
                }`}
              >
                Assigned to @{assigneeName}
                {task.assignedTo === currentUserId ? " (you)" : ""}
              </span>
            ) : (
              <span className="task__assignee task__assignee--empty">
                Unassigned
              </span>
            ))}
          {timingInfo ? (
            <time
              className={`task__deadline is-${timingInfo.state}`}
              dateTime={task.deadline ?? undefined}
              title={timingInfo.fullLabel}
            >
              <CalendarIcon />
              {timingInfo.label}
            </time>
          ) : (
            <span className="task__deadline task__deadline--empty">
              <CalendarIcon />
              {task.timing === "scheduled" ? "No time set" : "No deadline"}
            </span>
          )}
          {task.repeat && (
            <span
              className="task__repeat"
              title={`Repeats ${describeRepeat(task.repeat).toLowerCase()}`}
            >
              <RepeatIcon />
              {describeRepeat(task.repeat)}
            </span>
          )}
          {task.completed && completionSecondsLeft !== null && (
            <span
              className="task__settle"
              title="Untick now to undo. The completion is saved to History when the timer ends."
            >
              <UndoIcon />
              Undo · {completionSecondsLeft}s
            </span>
          )}
          <span
            className={`task__progress-value${progressDirty ? " is-draft" : ""}`}
            aria-hidden="true"
          >
            {cardProgress}%
          </span>
        </div>

        {canAssign && members.length > 0 && (
          <label className="task__assign">
            <span className="task__assign-label">Assign to</span>
            <select
              className="task__assign-select"
              value={task.assignedTo ?? ""}
              onChange={(event) =>
                onAssign?.(task.id, event.target.value || null)
              }
              aria-label={`Assign "${task.text}" to a team member`}
            >
              <option value="">Unassigned</option>
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  @{member.username}
                </option>
              ))}
            </select>
          </label>
        )}

        <label
          className={`task__progress${progressDirty ? " is-draft" : ""}`}
        >
          <span className="sr-only">Progress for "{task.text}"</span>
          <input
            className="task__range"
            type="range"
            min={0}
            max={100}
            step={5}
            value={cardProgress}
            onChange={(event) => {
              const next = Math.max(task.progress, Number(event.target.value));
              // Keep the thumb at the saved percentage when someone drags backward.
              if (next !== Number(event.target.value)) {
                event.target.value = String(next);
              }
              setDraftProgress(next === task.progress ? null : next);
            }}
            style={{ "--fill": `${cardProgress}%` } as CSSProperties}
            title={
              task.progress > 0
                ? `Saved at ${task.progress}% — progress can only go up`
                : undefined
            }
            aria-valuetext={`${cardProgress}%${
              progressDirty ? " (unsaved)" : ""
            } complete`}
          />
        </label>

        {progressDirty && (
          <div
            className="task__progress-draft"
            role="group"
            aria-label="Unsaved progress"
          >
            <span className="task__progress-draft-label">
              Unsaved · {cardProgress}%
            </span>
            <div className="task__progress-draft-actions">
              <button
                className="btn-ghost task__progress-discard"
                type="button"
                onClick={() => setDraftProgress(null)}
              >
                Discard
              </button>
              <button
                className="btn-save task__progress-save"
                type="button"
                onClick={saveCardProgress}
              >
                Save progress
              </button>
            </div>
          </div>
        )}

        <div className="task__progress-actions">
          {settledComplete && (
            <button
              className="task__text-btn task__reopen-btn"
              type="button"
              onClick={() => onToggle(task.id, false)}
              title="Restore this task and remove its completion from History."
            >
              <UndoIcon />
              Reopen
            </button>
          )}
          <button
            className="task__text-btn task__log-btn"
            type="button"
            onClick={startLogging}
            aria-expanded={logging}
          >
            <NoteIcon />
            Log progress
          </button>
          {notes.length > 0 && (
            <button
              className="task__text-btn task__notes-toggle"
              type="button"
              onClick={() => setNotesOpen((open) => !open)}
              aria-expanded={notesOpen}
              aria-controls={notesId}
            >
              {notesOpen ? "Hide notes" : `Notes (${notes.length})`}
            </button>
          )}
          {activity.length > 0 && (
            <button
              className="task__text-btn task__steps-toggle"
              type="button"
              onClick={() => setStepsOpen((open) => !open)}
              aria-expanded={stepsOpen}
              aria-controls={stepsId}
            >
              {stepsOpen
                ? "Hide progress steps"
                : `Progress steps (${activity.length})`}
            </button>
          )}
        </div>

        {stepsOpen && activity.length > 0 && (
          <ol className="task__activity" id={stepsId}>
            {[...activity].reverse().map((step) => {
              const stepDate = new Date(step.createdAt);
              const stepDateValid = !Number.isNaN(stepDate.getTime());

              return (
                <li
                  className={`task__activity-item is-${step.type}`}
                  key={step.id}
                >
                  <span className="task__activity-dot" aria-hidden="true" />
                  <div className="task__activity-body">
                    <p className="task__activity-message">{step.message}</p>
                    <div className="task__activity-meta">
                      <span className="task__note-progress">
                        {step.progress}%
                      </span>
                      {showAuthors && step.username && (
                        <span className="task__note-author">
                          @{step.username}
                        </span>
                      )}
                      <time
                        className="task__note-time"
                        dateTime={
                          stepDateValid ? stepDate.toISOString() : undefined
                        }
                      >
                        {stepDateValid
                          ? formatHistoryDate(stepDate)
                          : "Time unavailable"}
                      </time>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {notes.length > 0 && (
          <div className="task__notes" id={notesId}>
            {notesOpen ? (
              <ol className="task__note-list">
                {notes.map((note) => {
                  const noteDate = new Date(note.createdAt);
                  const validDate = !Number.isNaN(noteDate.getTime());

                  return (
                    <li className="task__note" key={note.id}>
                      <div className="task__note-head">
                        <span className="task__note-progress">
                          {note.progress}%
                        </span>
                        <span className="task__note-meta">
                          {showAuthors && note.username && (
                            <span className="task__note-author">
                              @{note.username}
                            </span>
                          )}
                          <time
                            className="task__note-time"
                            dateTime={validDate ? noteDate.toISOString() : undefined}
                          >
                            {validDate
                              ? formatHistoryDate(noteDate)
                              : "Time unavailable"}
                          </time>
                        </span>
                      </div>
                      <p className="task__note-text">{note.note}</p>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="task__note-preview">
                <span className="task__note-progress">
                  {latestNote.progress}%
                </span>
                {showAuthors && latestNote.username && (
                  <span className="task__note-author">
                    @{latestNote.username}
                  </span>
                )}
                <span className="task__note-preview-text">
                  {latestNote.note}
                </span>
              </p>
            )}
          </div>
        )}
      </div>

      {logging && (
        <form
          className="task-editor progress-editor"
          onSubmit={handleLogSave}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              setLogging(false);
            }
          }}
        >
          <div className="task-editor__fields">
            <label className="field">
              <span className="field__label">
                Progress · {logProgress}%
              </span>
              <input
                className="task__range"
                type="range"
                min={0}
                max={100}
                step={5}
                value={logProgress}
                onChange={(event) => {
                  const next = Math.max(
                    task.progress,
                    Number(event.target.value),
                  );
                  if (next !== Number(event.target.value)) {
                    event.target.value = String(next);
                  }
                  setLogProgress(next);
                }}
                style={{ "--fill": `${logProgress}%` } as CSSProperties}
                aria-valuetext={`${logProgress}% complete`}
              />
              <span className="field__hint">
                {task.progress > 0
                  ? `Saved at ${task.progress}%. Progress can only go up.`
                  : "Progress can only go up once it is saved."}
              </span>
            </label>

            <label className="field">
              <span className="field__label">What did you get done?</span>
              <textarea
                className="field__input field__textarea"
                rows={3}
                value={logNote}
                onChange={(event) => setLogNote(event.target.value)}
                maxLength={500}
                placeholder="Optional: describe what changed with this update…"
              />
            </label>
          </div>

          <div className="task-editor__actions">
            <button
              className="btn-ghost"
              type="button"
              onClick={() => setLogging(false)}
            >
              Cancel
            </button>
            <button
              className="btn-save"
              type="submit"
              disabled={!canSaveProgress}
            >
              Save progress
            </button>
          </div>
        </form>
      )}

      {editing && (
        <form
          className="task-editor"
          onSubmit={handleSave}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              cancelEditing();
            }
          }}
        >
          <div className="task-editor__fields">
            <label className="field">
              <span className="field__label">Task</span>
              <input
                className="field__input"
                type="text"
                value={draft.text}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    text: event.target.value,
                  }))
                }
                maxLength={120}
                autoFocus
                aria-invalid={draftError}
              />
            </label>

            <label className="field">
              <span className="field__label">Description</span>
              <textarea
                className="field__input field__textarea"
                rows={3}
                value={draft.description}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
                maxLength={600}
                placeholder="Add notes, links, or details…"
              />
            </label>

            <div className="task-editor__row">
              <div className="field field--timing">
                <span className="field__label">When</span>
                <div
                  className="timing-toggle"
                  role="group"
                  aria-label="Task timing"
                >
                  <button
                    className={`timing-toggle__btn${
                      draft.timing === "deadline" ? " is-active" : ""
                    }`}
                    type="button"
                    aria-pressed={draft.timing === "deadline"}
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        timing: "deadline",
                      }))
                    }
                  >
                    Due by
                  </button>
                  <button
                    className={`timing-toggle__btn${
                      draft.timing === "scheduled" ? " is-active" : ""
                    }`}
                    type="button"
                    aria-pressed={draft.timing === "scheduled"}
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        timing: "scheduled",
                      }))
                    }
                  >
                    Do at
                  </button>
                </div>
                <input
                  className="field__input"
                  type="datetime-local"
                  step={60}
                  value={draft.deadline}
                  onChange={(event) => {
                    setDraftTimeError(false);
                    setDraft((current) => ({
                      ...current,
                      deadline: event.target.value,
                    }));
                  }}
                  aria-label={
                    draft.timing === "deadline"
                      ? "Deadline"
                      : "Time to do the task"
                  }
                />
                <span className="field__hint">
                  {draft.timing === "deadline"
                    ? "Finish it by this moment."
                    : "Meant for this moment, not before it."}
                </span>
              </div>

              <label className="field field--priority">
                <span className="field__label">Priority</span>
                <select
                  className="field__input"
                  value={draft.priority ?? ""}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      priority: parsePriority(event.target.value),
                    }))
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

              <label className="field field--category">
                <span className="field__label">Category</span>
                <select
                  className="field__input"
                  value={draft.category ?? ""}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      category: parseCategory(event.target.value),
                    }))
                  }
                >
                  <option value="">{NO_CATEGORY_LABEL}</option>
                  {TASK_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </label>

              <div className="field field--repeat">
                <span className="field__label">Repeat</span>
                <label className="repeat-toggle">
                  <input
                    type="checkbox"
                    checked={draft.repeat !== null}
                    onChange={(event) => {
                      setDraftTimeError(false);
                      setDraft((current) => ({
                        ...current,
                        repeat: event.target.checked
                          ? { every: 1, unit: "day" }
                          : null,
                      }));
                    }}
                  />
                  <span className="repeat-toggle__text">
                    {draft.repeat
                      ? describeRepeat(draft.repeat)
                      : "Does not repeat"}
                  </span>
                </label>
                {draft.repeat && (
                  <div className="repeat-config">
                    <span className="repeat-config__prefix">Every</span>
                    <input
                      className="field__input repeat-config__count"
                      type="number"
                      min={MIN_REPEAT_EVERY}
                      max={MAX_REPEAT_EVERY}
                      value={draft.repeat.every}
                      onChange={(event) => {
                        const next = Number(event.target.value);
                        const every = Number.isFinite(next)
                          ? Math.min(
                              MAX_REPEAT_EVERY,
                              Math.max(MIN_REPEAT_EVERY, Math.round(next)),
                            )
                          : MIN_REPEAT_EVERY;
                        setDraft((current) =>
                          current.repeat
                            ? {
                                ...current,
                                repeat: { ...current.repeat, every },
                              }
                            : current,
                        );
                      }}
                      aria-label="Repeat interval"
                    />
                    <select
                      className="field__input repeat-config__unit"
                      value={draft.repeat.unit}
                      onChange={(event) => {
                        const unit = event.target.value as RepeatUnit;
                        setDraft((current) =>
                          current.repeat
                            ? {
                                ...current,
                                repeat: { ...current.repeat, unit },
                              }
                            : current,
                        );
                      }}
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
                  {draft.repeat
                    ? draft.deadline
                      ? "The next occurrence starts when this interval ends."
                      : "Give the repeat a time to start from."
                    : "Leave off for a one-time task."}
                </span>
              </div>
            </div>
          </div>

          {sharedInfo && (
            <label className="field task-editor__scope">
              <span className="field__label">Apply this edit to</span>
              <select
                className="field__input"
                value={editScope}
                onChange={(event) =>
                  setEditScope(event.target.value as SharedEditScope)
                }
              >
                <option value="mine">Only my list</option>
                <option value="both">
                  {others.length > 1
                    ? "Everyone's lists"
                    : "Both people's lists"}
                </option>
              </select>
              <span className="field__hint">
                Completion always stays separate, whichever you choose.
              </span>
            </label>
          )}

          {draftError && (
            <p className="task-editor__error" role="alert">
              Give this task a name.
            </p>
          )}

          {draftTimeError && (
            <p className="task-editor__error" role="alert">
              A repeating task needs a date and time.
            </p>
          )}

          <div className="task-editor__actions">
            <button className="btn-ghost" type="button" onClick={cancelEditing}>
              Cancel
            </button>
            <button className="btn-save" type="submit">
              Save changes
            </button>
          </div>
        </form>
      )}
    </li>
  );
}
