import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import {
  acceptSharedTask,
  ApiError,
  declineSharedTask,
  type SharedTaskRequest,
} from "../lib/api";
import { formatHistoryDate } from "../lib/storage";
import { CheckIcon, CloseIcon, ShareIcon, TrashIcon } from "./Icons";

interface SharedTasksDialogProps {
  incoming: SharedTaskRequest[];
  outgoing: SharedTaskRequest[];
  onClose?: () => void;
  onChange: () => void;
  onRequestDelete: (request: SharedTaskRequest) => void;
  inline?: boolean;
}

interface OutgoingGroup {
  key: string;
  taskText: string;
  requests: SharedTaskRequest[];
  createdAt: number;
}

function groupOutgoing(requests: SharedTaskRequest[]): OutgoingGroup[] {
  const groups = new Map<string, OutgoingGroup>();
  for (const request of requests) {
    const key = request.task.id || request.id;
    const existing = groups.get(key);
    if (existing) {
      existing.requests.push(request);
      existing.createdAt = Math.max(existing.createdAt, request.createdAt);
    } else {
      groups.set(key, {
        key,
        taskText: request.task.text,
        requests: [request],
        createdAt: request.createdAt,
      });
    }
  }
  return [...groups.values()].sort((a, b) => b.createdAt - a.createdAt);
}

function statusOf(requests: SharedTaskRequest[]): "pending" | "active" | "declined" {
  if (requests.some((request) => request.status === "accepted")) return "active";
  if (requests.some((request) => request.status === "pending")) return "pending";
  return "declined";
}

function mentionPeople(requests: SharedTaskRequest[]): string {
  const names = requests.map((request) => `@${request.recipient.username}`);
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

export default function SharedTasksDialog({
  incoming,
  outgoing,
  onClose,
  onChange,
  onRequestDelete,
  inline = false,
}: SharedTasksDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const outgoingGroups = groupOutgoing(outgoing);

  useEffect(() => {
    if (inline) return;

    const dialog = dialogRef.current;
    if (!dialog) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    if (!dialog.open) dialog.showModal();
    document.body.classList.add("is-modal-open");
    closeButtonRef.current?.focus({ preventScroll: true });

    return () => {
      document.body.classList.remove("is-modal-open");
      if (dialog.open) dialog.close();
      previousFocusRef.current?.focus({ preventScroll: true });
    };
  }, [inline]);

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) onClose?.();
  }

  async function runAction(
    request: SharedTaskRequest,
    action: "accept" | "decline" | "delete",
  ) {
    if (busyId) return;

    setBusyId(request.id);
    setError("");
    setNotice("");

    try {
      if (action === "accept") {
        await acceptSharedTask(request.id);
        setNotice(`Added “${request.task.text}” to your personal list.`);
      } else if (action === "decline") {
        await declineSharedTask(request.id);
        setNotice("Request declined.");
      } else {
        onRequestDelete(request);
        return;
      }
      onChange();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Couldn’t update that shared task.",
      );
    } finally {
      setBusyId(null);
    }
  }

  function renderRequest(
    request: SharedTaskRequest,
    mode: "incoming" | "outgoing",
  ) {
    const other =
      mode === "incoming" ? request.owner : request.recipient;
    const date = new Date(request.createdAt);
    const validDate = !Number.isNaN(date.getTime());

    return (
      <li className="shared-request" key={request.id}>
        <span className="shared-request__avatar" aria-hidden="true">
          {other.username.charAt(0).toUpperCase()}
        </span>
        <div className="shared-request__body">
          <p className="shared-request__task">{request.task.text}</p>
          <p className="shared-request__meta">
            {mode === "incoming" ? "Shared by " : "Shared with "}
            <strong>@{other.username}</strong>
            {validDate ? ` · ${formatHistoryDate(date)}` : ""}
          </p>
          {mode === "outgoing" && (
            <span className={`shared-request__status is-${request.status}`}>
              {request.status === "pending"
                ? "Waiting to accept"
                : request.status === "accepted"
                  ? "Shared and active"
                  : "Declined"}
            </span>
          )}
        </div>
        {mode === "incoming" ? (
          <span className="shared-request__actions">
            <button
              className="shared-request__accept"
              type="button"
              onClick={() => runAction(request, "accept")}
              disabled={busyId !== null}
            >
              <CheckIcon />
              Accept
            </button>
            <button
              className="shared-request__icon-btn"
              type="button"
              onClick={() => runAction(request, "decline")}
              disabled={busyId !== null}
              aria-label={`Decline “${request.task.text}”`}
              title="Decline"
            >
              <CloseIcon />
            </button>
          </span>
        ) : (
          <button
            className="shared-request__icon-btn"
            type="button"
            onClick={() => runAction(request, "delete")}
            disabled={busyId !== null}
            aria-label={`Remove “${request.task.text}” from sharing`}
            title="Remove shared task"
          >
            <TrashIcon />
          </button>
        )}
      </li>
    );
  }

  function renderOutgoingGroup(group: OutgoingGroup) {
    const date = new Date(group.createdAt);
    const validDate = !Number.isNaN(date.getTime());
    const status = statusOf(group.requests);
    const pending = group.requests.filter(
      (request) => request.status === "pending",
    );
    const accepted = group.requests.filter(
      (request) => request.status === "accepted",
    );

    let statusLabel = "Shared and active";
    if (status === "pending") {
      statusLabel = "Waiting to accept";
    } else if (status === "declined") {
      statusLabel = "Declined";
    } else if (pending.length > 0) {
      statusLabel = `Active · waiting for ${pending.length}`;
    }

    return (
      <li className="shared-request" key={group.key}>
        <span className="shared-request__avatar" aria-hidden="true">
          {group.taskText.charAt(0).toUpperCase()}
        </span>
        <div className="shared-request__body">
          <p className="shared-request__task">{group.taskText}</p>
          <p className="shared-request__meta">
            Shared with <strong>{mentionPeople(group.requests)}</strong>
            {validDate ? ` · ${formatHistoryDate(date)}` : ""}
          </p>
          <span className={`shared-request__status is-${status}`}>
            {statusLabel}
            {accepted.length > 0 && pending.length > 0
              ? ` · ${accepted.length} accepted`
              : ""}
          </span>
        </div>
        <button
          className="shared-request__icon-btn"
          type="button"
          onClick={() => {
            const first = group.requests[0];
            if (first) void runAction(first, "delete");
          }}
          disabled={busyId !== null}
          aria-label={`Remove “${group.taskText}” from sharing`}
          title="Remove shared task"
        >
          <TrashIcon />
        </button>
      </li>
    );
  }

  const content = (
    <>
      <header className="history-panel__header">
        <div>
          <p className="eyebrow">Personal, not team</p>
          <h2 id="sharedTitle">Shared tasks</h2>
          <p className="history-panel__subtitle" id="sharedSubtitle">
            Each person gets the task in their own todo list and checks it off
            independently.
          </p>
        </div>
        {!inline && (
          <button
            className="icon-btn"
            type="button"
            ref={closeButtonRef}
            onClick={onClose}
            aria-label="Close shared tasks"
          >
            <CloseIcon />
          </button>
        )}
      </header>

      <div className="history-panel__body shared-panel__body">
        <div className="shared-section">
          <div className="shared-section__head">
            <h3>Requests for you</h3>
            <span className="shared-section__count">{incoming.length}</span>
          </div>
          {incoming.length === 0 ? (
            <p className="shared-empty">
              Nothing waiting. When someone shares a personal task with you,
              it will appear here first.
            </p>
          ) : (
            <ul className="shared-request-list">
              {incoming.map((request) => renderRequest(request, "incoming"))}
            </ul>
          )}
        </div>

        <div className="shared-section">
          <div className="shared-section__head">
            <h3>You shared</h3>
            <span className="shared-section__count">
              {outgoingGroups.length}
            </span>
          </div>
          {outgoingGroups.length === 0 ? (
            <p className="shared-empty">
              Open a personal task&apos;s details and add someone to share it.
            </p>
          ) : (
            <ul className="shared-request-list">
              {outgoingGroups.map((group) => renderOutgoingGroup(group))}
            </ul>
          )}
        </div>

        {notice && (
          <p className="shared-notice" role="status">
            <ShareIcon />
            {notice}
          </p>
        )}
        {error && (
          <p className="shared-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </>
  );

  if (inline) {
    return (
      <section className="history-panel shared-panel shared-panel--inline">
        {content}
      </section>
    );
  }

  return (
    <dialog
      className="history-dialog shared-dialog"
      ref={dialogRef}
      onClick={handleBackdropClick}
      aria-labelledby="sharedTitle"
      aria-describedby="sharedSubtitle"
      onCancel={(event) => {
        event.preventDefault();
        onClose?.();
      }}
    >
      <section className="history-panel shared-panel">{content}</section>
    </dialog>
  );
}
