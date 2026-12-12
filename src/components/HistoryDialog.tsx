import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import {
  describeRepeat,
  describeTiming,
  formatHistoryDate,
  formatLateness,
  NO_CATEGORY_LABEL,
  NO_PRIORITY_LABEL,
  PRIORITY_LABELS,
  type HistoryEntry,
} from "../lib/storage";
import { CheckIcon, ClockIcon, CloseIcon, RepeatIcon } from "./Icons";

interface HistoryDialogProps {
  history: HistoryEntry[];
  showAuthors?: boolean;
  onClose?: () => void;
  onClear: () => void;
  inline?: boolean;
}

export default function HistoryDialog({
  history,
  showAuthors = false,
  onClose,
  onClear,
  inline = false,
}: HistoryDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const confirmTimerRef = useRef<number | undefined>(undefined);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    if (inline) return;

    const dialog = dialogRef.current;
    if (!dialog) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (!dialog.open) {
      dialog.showModal();
    }

    document.body.classList.add("is-modal-open");
    closeButtonRef.current?.focus({ preventScroll: true });

    return () => {
      document.body.classList.remove("is-modal-open");
      if (dialog.open) dialog.close();
      previousFocusRef.current?.focus({ preventScroll: true });
    };
  }, [inline]);

  useEffect(() => {
    return () => window.clearTimeout(confirmTimerRef.current);
  }, []);

  useEffect(() => {
    if (history.length > 0) return;
    window.clearTimeout(confirmTimerRef.current);
    setConfirmingClear(false);
  }, [history.length]);

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) {
      onClose?.();
    }
  }

  function handleClear() {
    if (!confirmingClear) {
      setConfirmingClear(true);
      window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = window.setTimeout(() => {
        setConfirmingClear(false);
      }, 3500);
      return;
    }

    window.clearTimeout(confirmTimerRef.current);
    setConfirmingClear(false);
    onClear();
    closeButtonRef.current?.focus({ preventScroll: true });
  }

  const content = (
    <>
      {!inline && (
        <header className="history-panel__header">
          <div>
            <p className="eyebrow">Archive</p>
            <h2 id="historyTitle">Completion history</h2>
            <p className="history-panel__subtitle" id="historySubtitle">
              {showAuthors
                ? "Every finished task and missed repeat in this shared list is saved with its full trail."
                : "Every task you finish and every repeat that passes is saved with its full trail."}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            className="icon-btn"
            type="button"
            onClick={onClose}
            aria-label="Close history"
          >
            <CloseIcon />
          </button>
        </header>
      )}

      <div className="history-panel__body">
        <ol className="history-list" hidden={history.length === 0}>
          {history.map((entry) => {
            const completedDate = new Date(entry.completedAt);
            const validDate = !Number.isNaN(completedDate.getTime());
            const missed = entry.outcome === "missed";
            const lateLabel =
              !missed && entry.timing === "deadline"
                ? formatLateness(entry.deadline, entry.completedAt)
                : null;
            const timingInfo = describeTiming(
              entry.deadline,
              entry.timing,
              true,
            );
            const expanded = expandedId === entry.id;
            const detailsId = `history-details-${entry.id}`;

            return (
              <li
                className={`history-item${expanded ? " is-open" : ""}`}
                key={entry.id}
              >
                <span
                  className={`history-item__check${
                    missed ? " is-missed" : ""
                  }`}
                  aria-hidden="true"
                >
                  {missed ? <ClockIcon /> : <CheckIcon />}
                </span>
                <div className="history-item__body">
                  <p className="history-item__text">{entry.text}</p>
                  <div className="history-item__meta">
                    {entry.priority && (
                      <span
                        className={`task__priority is-${entry.priority}`}
                        title={`Priority: ${PRIORITY_LABELS[entry.priority]}`}
                      >
                        {PRIORITY_LABELS[entry.priority]}
                      </span>
                    )}
                    {entry.category && (
                      <span
                        className="task__category"
                        title={`Category: ${entry.category}`}
                      >
                        {entry.category}
                      </span>
                    )}
                    {showAuthors && entry.username && (
                      <span className="history-item__author">
                        @{entry.username}
                      </span>
                    )}
                    <time
                      className="history-item__time"
                      dateTime={validDate ? completedDate.toISOString() : undefined}
                    >
                      {validDate
                        ? formatHistoryDate(completedDate)
                        : "Date unavailable"}
                    </time>
                    {lateLabel && (
                      <span
                        className="history-item__late"
                        title={`Completed ${lateLabel} after the deadline`}
                      >
                        {lateLabel}
                      </span>
                    )}
                    {missed && (
                      <span
                        className="history-item__missed"
                        title="This occurrence passed without being completed."
                      >
                        Missed
                      </span>
                    )}
                  </div>

                  <button
                    className="history-item__expand"
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={detailsId}
                    onClick={() =>
                      setExpandedId((current) =>
                        current === entry.id ? null : entry.id,
                      )
                    }
                  >
                    {expanded ? "Hide task & progress" : "Task & progress"}{" "}
                    <span className="history-item__step-count">
                      {entry.activity.length}
                    </span>
                  </button>

                  {expanded && (
                    <div className="history-item__details" id={detailsId}>
                      {entry.description && (
                        <p className="history-item__description">
                          {entry.description}
                        </p>
                      )}

                      <dl className="history-item__facts">
                        <div>
                          <dt>
                            {entry.timing === "scheduled"
                              ? "Scheduled for"
                              : "Deadline"}
                          </dt>
                          <dd>
                            {timingInfo
                              ? timingInfo.fullLabel.replace(
                                  /^(Deadline|Scheduled): /,
                                  "",
                                )
                              : "No time set"}
                          </dd>
                        </div>
                        <div>
                          <dt>Priority</dt>
                          <dd>
                            {entry.priority
                              ? PRIORITY_LABELS[entry.priority]
                              : NO_PRIORITY_LABEL}
                          </dd>
                        </div>
                        <div>
                          <dt>Category</dt>
                          <dd>{entry.category ?? NO_CATEGORY_LABEL}</dd>
                        </div>
                        {entry.repeat && (
                          <div>
                            <dt>Repeats</dt>
                            <dd>
                              <RepeatIcon className="history-fact__icon" />
                              {describeRepeat(entry.repeat)}
                            </dd>
                          </div>
                        )}
                        <div>
                          <dt>Added by</dt>
                          <dd>
                            {entry.createdByName
                              ? `@${entry.createdByName}`
                              : "Unknown"}
                          </dd>
                        </div>
                        <div>
                          <dt>Assigned to</dt>
                          <dd>
                            {entry.assignedToName
                              ? `@${entry.assignedToName}`
                              : "Unassigned"}
                          </dd>
                        </div>
                        <div>
                          <dt>{missed ? "Outcome" : "Completed by"}</dt>
                          <dd>
                            {missed
                              ? "Not completed"
                              : entry.username
                                ? `@${entry.username}`
                                : "Unknown"}
                          </dd>
                        </div>
                      </dl>

                      <div className="history-timeline__head">
                        <h3>Progress at each step</h3>
                        <span>{entry.progress}%</span>
                      </div>

                      <ol className="history-timeline">
                        {[...entry.activity].reverse().map((step) => {
                          const stepDate = new Date(step.createdAt);
                          const stepDateValid = !Number.isNaN(
                            stepDate.getTime(),
                          );

                          return (
                            <li
                              className={`history-timeline__item is-${step.type}`}
                              key={step.id}
                            >
                              <span
                                className="history-timeline__dot"
                                aria-hidden="true"
                              />
                              <div className="history-timeline__body">
                                <p className="history-timeline__message">
                                  {step.message}
                                </p>
                                <div className="history-timeline__meta">
                                  <span className="task__note-progress">
                                    {step.progress}%
                                  </span>
                                  {step.username && (
                                    <span className="task__note-author">
                                      @{step.username}
                                    </span>
                                  )}
                                  <time
                                    className="task__note-time"
                                    dateTime={
                                      stepDateValid
                                        ? stepDate.toISOString()
                                        : undefined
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
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        <div className="history-empty" hidden={history.length > 0}>
          <span className="history-empty__art" aria-hidden="true">
            <ClockIcon />
          </span>
          <p className="history-empty__title">Nothing archived yet</p>
          <p className="history-empty__text">
            Finish a task or let a repeat pass and it will be saved here.
          </p>
        </div>
      </div>

      <footer className="history-panel__footer">
        <p className="history-meta">
          {history.length === 0
            ? "Nothing saved yet"
            : `${history.length} ${
                history.length === 1 ? "entry" : "entries"
              } saved`}
        </p>
        <button
          className={`clear-history${confirmingClear ? " is-confirming" : ""}`}
          type="button"
          onClick={handleClear}
          hidden={history.length === 0}
          aria-label={confirmingClear ? "Confirm clear all history" : undefined}
        >
          {confirmingClear ? "Confirm clear" : "Clear history"}
        </button>
      </footer>
    </>
  );

  if (inline) {
    return (
      <section
        className="history-panel history-panel--inline"
        aria-label="Completion history"
      >
        {content}
      </section>
    );
  }

  return (
    <dialog
      ref={dialogRef}
      className="history-dialog"
      aria-labelledby="historyTitle"
      aria-describedby="historySubtitle"
      onCancel={(event) => {
        event.preventDefault();
        onClose?.();
      }}
      onClick={handleBackdropClick}
    >
      <section className="history-panel">{content}</section>
    </dialog>
  );
}
