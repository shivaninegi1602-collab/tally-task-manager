import { useMemo, type CSSProperties, type ReactNode } from "react";
import type { Space, SpaceMember } from "../lib/api";
import {
  describeTiming,
  formatHistoryDate,
  parseDeadlineDate,
  type HistoryEntry,
  type Task,
} from "../lib/storage";
import {
  CheckIcon,
  ClockIcon,
  PersonIcon,
  PlusIcon,
  ShareIcon,
  UsersIcon,
} from "./Icons";

interface DashboardViewProps {
  tasks: Task[];
  history: HistoryEntry[];
  space: Space | null;
  spaces: Space[];
  contacts: SpaceMember[];
  currentUserId: string;
  ready: boolean;
  onOpenTasks: () => void;
  onOpenHistory: () => void;
  onOpenTeams: () => void;
  onOpenPeople: () => void;
  onToggle: (id: string, completed: boolean) => void;
}

function deadlineTime(task: Task): number {
  if (!task.deadline) return Number.POSITIVE_INFINITY;
  const date = parseDeadlineDate(task.deadline);
  return date ? date.getTime() : Number.POSITIVE_INFINITY;
}

function sortByDeadline(list: Task[]): Task[] {
  return [...list].sort((a, b) => deadlineTime(a) - deadlineTime(b));
}

function Panel({
  title,
  hint,
  icon,
  footer,
  children,
}: {
  title: string;
  hint: string;
  icon: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="dash-panel">
      <header className="dash-panel__head">
        <span className="dash-panel__icon" aria-hidden="true">
          {icon}
        </span>
        <div>
          <h2>{title}</h2>
          <p>{hint}</p>
        </div>
      </header>
      {children}
      {footer && <footer className="dash-panel__foot">{footer}</footer>}
    </section>
  );
}

export default function DashboardView({
  tasks,
  history,
  space,
  spaces,
  contacts,
  currentUserId,
  ready,
  onOpenTasks,
  onOpenHistory,
  onOpenTeams,
  onOpenPeople,
  onToggle,
}: DashboardViewProps) {
  const stats = useMemo(() => {
    const open = tasks.filter((task) => !task.completed);
    const done = tasks.length - open.length;
    // Scheduled "do at" tasks can be ready or planned, but never overdue.
    const overdue = tasks.filter(
      (task) =>
        task.timing !== "scheduled" &&
        describeTiming(task.deadline, task.timing, task.completed)?.state ===
          "overdue",
    ).length;
    const percent =
      tasks.length === 0 ? 0 : Math.round((done / tasks.length) * 100);

    return { open, done, overdue, percent };
  }, [tasks]);

  const attention = useMemo(
    () =>
      sortByDeadline(
        stats.open.filter((task) => {
          const state = describeTiming(
            task.deadline,
            task.timing,
            false,
          )?.state;
          return state === "overdue" || state === "today" || state === "ready";
        }),
      ).slice(0, 5),
    [stats.open],
  );

  const upcoming = useMemo(
    () =>
      sortByDeadline(
        stats.open.filter((task) => {
          const state = describeTiming(
            task.deadline,
            task.timing,
            false,
          )?.state;
          return state === "soon" || state === "later" || state === "planned";
        }),
      ).slice(0, 5),
    [stats.open],
  );

  const recent = history
    .filter((entry) => entry.outcome !== "missed")
    .slice(0, 4);
  const listName = space ? space.name : "My tasks";
  const openLabel = `${stats.open.length} open ${
    stats.open.length === 1 ? "task" : "tasks"
  }`;

  return (
    <div className="dashboard">
      <section className="dash-hero">
        <div className="dash-hero__copy">
          <p className="eyebrow">{space ? "Shared list" : "Personal list"}</p>
          <h2>{listName}</h2>
          <p className="dash-hero__subtitle">
            {!ready
              ? "Loading this list…"
              : tasks.length === 0
                ? "A fresh page. Add a task when you are ready."
                : `${openLabel} · ${stats.done} finished`}
          </p>
          <div className="dash-hero__actions">
            <button className="btn-add" type="button" onClick={onOpenTasks}>
              <PlusIcon />
              Add a task
            </button>
            <button className="btn-ghost" type="button" onClick={onOpenHistory}>
              <ClockIcon />
              History
            </button>
          </div>
        </div>

        <div
          className="progress"
          role="img"
          aria-label={
            tasks.length === 0
              ? "No tasks yet, 0% complete"
              : `${stats.percent}% complete, ${stats.done} of ${tasks.length} done`
          }
          style={{ "--progress": stats.percent } as CSSProperties}
        >
          <div className="progress__ring">
            <span className="progress__value">{stats.percent}%</span>
          </div>
          <span className="progress__label">done</span>
        </div>
      </section>

      <div className="dash-stats">
        <article className="dash-stat">
          <span className="dash-stat__label">Open</span>
          <strong>{stats.open.length}</strong>
          <span className="dash-stat__hint">Still to finish</span>
        </article>
        <article className="dash-stat is-overdue">
          <span className="dash-stat__label">Overdue</span>
          <strong>{stats.overdue}</strong>
          <span className="dash-stat__hint">Past their deadline</span>
        </article>
        <article className="dash-stat is-done">
          <span className="dash-stat__label">Done</span>
          <strong>{stats.done}</strong>
          <span className="dash-stat__hint">Finished in this list</span>
        </article>
        <article className="dash-stat is-history">
          <span className="dash-stat__label">History</span>
          <strong>{history.length}</strong>
          <span className="dash-stat__hint">Finishes and misses</span>
        </article>
      </div>

      <div className="dash-grid">
        <Panel
          title="Needs attention"
          hint={
            attention.length === 0
              ? "Nothing needs you right now"
              : "Due today, overdue, or ready now"
          }
          icon={<ClockIcon />}
          footer={
            <button className="dash-link" type="button" onClick={onOpenTasks}>
              Open the task list
            </button>
          }
        >
          {attention.length === 0 ? (
            <p className="dash-empty">
              Nothing pressing. Your next planned task is further out.
            </p>
          ) : (
            <ul className="dash-task-list">
              {attention.map((task) => {
                const info = describeTiming(
                  task.deadline,
                  task.timing,
                  false,
                );
                if (!info) return null;

                return (
                  <li className={`dash-task is-${info.state}`} key={task.id}>
                    <button
                      className="dash-task__check"
                      type="button"
                      onClick={() => onToggle(task.id, true)}
                      aria-label={`Complete ${task.text}`}
                    >
                      <CheckIcon />
                    </button>
                    <div className="dash-task__body">
                      <p className="dash-task__text">{task.text}</p>
                      <p className="dash-task__meta">
                        <span className={`dash-task__when is-${info.state}`}>
                          {info.label}
                        </span>
                        {space && task.assignedToName && (
                          <span>@{task.assignedToName}</span>
                        )}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel
          title="Coming up"
          hint={
            upcoming.length === 0
              ? "Nothing scheduled ahead"
              : "The next deadlines and planned tasks"
          }
          icon={<ShareIcon />}
        >
          {upcoming.length === 0 ? (
            <p className="dash-empty">
              Add a deadline or a do-at time and it will appear here.
            </p>
          ) : (
            <ul className="dash-task-list">
              {upcoming.map((task) => {
                const info = describeTiming(
                  task.deadline,
                  task.timing,
                  false,
                );
                if (!info) return null;

                return (
                  <li className={`dash-task is-${info.state}`} key={task.id}>
                    <span className="dash-task__dot" aria-hidden="true" />
                    <div className="dash-task__body">
                      <p className="dash-task__text">{task.text}</p>
                      <p className="dash-task__meta">
                        <span className={`dash-task__when is-${info.state}`}>
                          {info.label}
                        </span>
                        {space && task.assignedToName && (
                          <span>@{task.assignedToName}</span>
                        )}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel
          title="Recent finishes"
          hint="The last tasks you completed"
          icon={<CheckIcon />}
          footer={
            <button className="dash-link" type="button" onClick={onOpenHistory}>
              See full history
            </button>
          }
        >
          {recent.length === 0 ? (
            <p className="dash-empty">
              Finish a task and it will be saved here right away.
            </p>
          ) : (
            <ul className="dash-finish-list">
              {recent.map((entry) => {
                const date = new Date(entry.completedAt);
                const validDate = !Number.isNaN(date.getTime());

                return (
                  <li className="dash-finish" key={entry.id}>
                    <span className="dash-finish__check" aria-hidden="true">
                      <CheckIcon />
                    </span>
                    <div className="dash-finish__body">
                      <p>{entry.text}</p>
                      <span>
                        {validDate ? formatHistoryDate(date) : "Date unavailable"}
                        {space && entry.username ? ` · @${entry.username}` : ""}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel
          title={space ? "Team on this list" : "Teams and people"}
          hint={
            space
              ? `${space.members.length} ${
                  space.members.length === 1 ? "person" : "people"
                } with access`
              : "Your shared lists and saved people"
          }
          icon={space ? <UsersIcon /> : <PersonIcon />}
        >
          {space ? (
            <div className="dash-team">
              <div className="dash-team__identity">
                <span className="dash-team__avatar" aria-hidden="true">
                  {space.name.charAt(0).toUpperCase()}
                </span>
                <div>
                  <p className="dash-team__name">{space.name}</p>
                  <p className="dash-team__meta">
                    {space.ownerId === currentUserId
                      ? "You own this list"
                      : "Shared with you"}
                    {space.requests.length > 0
                      ? ` · ${space.requests.length} pending`
                      : ""}
                  </p>
                </div>
              </div>

              <ul className="dash-avatars" aria-label="People with access">
                {space.members.slice(0, 5).map((member) => (
                  <li key={member.id} title={`@${member.username}`}>
                    {member.username.charAt(0).toUpperCase()}
                  </li>
                ))}
                {space.members.length > 5 && (
                  <li className="is-more">+{space.members.length - 5}</li>
                )}
              </ul>

              <button className="dash-link" type="button" onClick={onOpenTeams}>
                Manage team
              </button>
            </div>
          ) : (
            <div className="dash-team">
              <p className="dash-empty">
                Personal tasks stay private. Create a shared list when you want
                to work with someone.
              </p>
              <div className="dash-team__links">
                <button
                  className="dash-tile"
                  type="button"
                  onClick={onOpenTeams}
                >
                  <UsersIcon />
                  <span>
                    <strong>{spaces.length}</strong>
                    shared {spaces.length === 1 ? "list" : "lists"}
                  </span>
                </button>
                <button
                  className="dash-tile"
                  type="button"
                  onClick={onOpenPeople}
                >
                  <PersonIcon />
                  <span>
                    <strong>{contacts.length}</strong>
                    saved {contacts.length === 1 ? "person" : "people"}
                  </span>
                </button>
              </div>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
