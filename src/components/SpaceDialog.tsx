import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import {
  addSpaceMember,
  approveSpaceRequest,
  createSpace,
  deleteSpace,
  rejectSpaceRequest,
  removeSpaceMember,
  ApiError,
  type Space,
} from "../lib/api";
import { CloseIcon, UsersIcon } from "./Icons";

interface SpaceDialogProps {
  mode: "create" | "manage";
  space: Space | null;
  currentUserId: string;
  onClose: () => void;
  onCreated: (space: Space) => void;
  onUpdated: (space: Space) => void;
  onRemoved: (spaceId: string) => void;
}

export default function SpaceDialog({
  mode,
  space,
  currentUserId,
  onClose,
  onCreated,
  onUpdated,
  onRemoved,
}: SpaceDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const confirmTimerRef = useRef<number | undefined>(undefined);

  const [currentSpace, setCurrentSpace] = useState<Space | null>(space);
  const [name, setName] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const isCreate = mode === "create";
  const isOwner = currentSpace?.ownerId === currentUserId;
  const pendingRequests = currentSpace?.requests ?? [];
  const myRequests = pendingRequests.filter(
    (request) => request.requestedBy.id === currentUserId,
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    if (!dialog.open) {
      dialog.showModal();
    }

    document.body.classList.add("is-modal-open");

    if (isCreate) {
      nameInputRef.current?.focus({ preventScroll: true });
    } else {
      closeButtonRef.current?.focus({ preventScroll: true });
    }

    return () => {
      document.body.classList.remove("is-modal-open");
      if (dialog.open) dialog.close();
      previousFocusRef.current?.focus({ preventScroll: true });
    };
  }, [isCreate]);

  useEffect(() => {
    return () => window.clearTimeout(confirmTimerRef.current);
  }, []);

  useEffect(() => {
    setCurrentSpace(space);
  }, [space]);

  function resetConfirmations() {
    window.clearTimeout(confirmTimerRef.current);
    setConfirmingLeave(false);
    setConfirmingDelete(false);
  }

  function startConfirmation(kind: "leave" | "delete") {
    resetConfirmations();
    if (kind === "leave") {
      setConfirmingLeave(true);
    } else {
      setConfirmingDelete(true);
    }

    confirmTimerRef.current = window.setTimeout(() => {
      setConfirmingLeave(false);
      setConfirmingDelete(false);
    }, 3500);
  }

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) {
      onClose();
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const trimmed = name.trim().replace(/\s+/g, " ");
    if (!trimmed) {
      setError("Give this shared list a name.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      const created = await createSpace(trimmed);
      onCreated(created);
      onClose();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Couldn’t create the shared list.",
      );
      setBusy(false);
    }
  }

  async function handleAddMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !currentSpace) return;

    const value = identifier.trim();
    if (!value) {
      setError("Enter a username or email address.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");

    try {
      const result = await addSpaceMember(currentSpace.id, value);
      setCurrentSpace(result.space);
      onUpdated(result.space);
      setIdentifier("");
      setNotice(
        result.requested
          ? "Request sent. The list owner needs to approve it."
          : "Access granted. They can open this list now.",
      );
      setBusy(false);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Couldn’t add that person.",
      );
      setBusy(false);
    }
  }

  async function handleApprove(requestId: string, memberUsername: string) {
    if (busy || !currentSpace) return;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      const updated = await approveSpaceRequest(currentSpace.id, requestId);
      setCurrentSpace(updated);
      onUpdated(updated);
      setNotice(`@${memberUsername} joined the list.`);
      setBusy(false);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Couldn’t approve that request.",
      );
      setBusy(false);
    }
  }

  async function handleReject(requestId: string) {
    if (busy || !currentSpace) return;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      const updated = await rejectSpaceRequest(currentSpace.id, requestId);
      setCurrentSpace(updated);
      onUpdated(updated);
      setNotice("Request removed.");
      setBusy(false);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Couldn’t remove that request.",
      );
      setBusy(false);
    }
  }

  async function handleRemoveMember(
    memberId: string,
    memberUsername: string,
  ) {
    if (busy || !currentSpace) return;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      const result = await removeSpaceMember(currentSpace.id, memberId);

      if (result.left) {
        onRemoved(currentSpace.id);
        onClose();
        return;
      }

      if (result.space) {
        setCurrentSpace(result.space);
        onUpdated(result.space);
      }
      setNotice(`@${memberUsername} no longer has access.`);
      setBusy(false);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : `Couldn’t remove @${memberUsername}.`,
      );
      setBusy(false);
    }
  }

  async function handleLeave() {
    if (busy || !currentSpace) return;

    if (!confirmingLeave) {
      startConfirmation("leave");
      return;
    }

    resetConfirmations();
    setBusy(true);
    setError("");

    try {
      await removeSpaceMember(currentSpace.id, currentUserId);
      onRemoved(currentSpace.id);
      onClose();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Couldn’t leave the shared list.",
      );
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (busy || !currentSpace) return;

    if (!confirmingDelete) {
      startConfirmation("delete");
      return;
    }

    resetConfirmations();
    setBusy(true);
    setError("");

    try {
      await deleteSpace(currentSpace.id);
      onRemoved(currentSpace.id);
      onClose();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Couldn’t delete the shared list.",
      );
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="history-dialog space-dialog"
      aria-labelledby="spaceTitle"
      aria-describedby="spaceSubtitle"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={handleBackdropClick}
    >
      <section className="history-panel space-panel">
        <header className="history-panel__header">
          <div>
            <p className="eyebrow">{isCreate ? "Shared list" : "Team"}</p>
            <h2 id="spaceTitle">
              {isCreate ? "New shared list" : currentSpace?.name}
            </h2>
            <p className="history-panel__subtitle" id="spaceSubtitle">
              {isCreate
                ? "Everyone you invite can see and edit the tasks in this list."
                : isOwner
                  ? "You own this team. Add people, approve requests, and assign tasks."
                  : "Everyone here shares these tasks, progress notes, and history."}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            className="icon-btn"
            type="button"
            onClick={onClose}
            aria-label="Close shared list settings"
          >
            <CloseIcon />
          </button>
        </header>

        <div className="history-panel__body space-panel__body">
          {isCreate ? (
            <form className="space-create" onSubmit={handleCreate} noValidate>
              <label className="field">
                <span className="field__label">List name</span>
                <input
                  ref={nameInputRef}
                  className="field__input"
                  type="text"
                  name="listName"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={60}
                  placeholder="Holiday plans, family jobs, project…"
                  disabled={busy}
                />
              </label>

              <p className="space-hint">
                Personal tasks stay private. Only this list is shared with the
                people you add. You can invite by username or email address.
              </p>

              {error && (
                <p className="space-error" role="alert">
                  {error}
                </p>
              )}

              <div className="space-create__actions">
                <button
                  className="btn-ghost"
                  type="button"
                  onClick={onClose}
                  disabled={busy}
                >
                  Cancel
                </button>
                <button className="btn-save" type="submit" disabled={busy}>
                  {busy ? "Creating…" : "Create list"}
                </button>
              </div>
            </form>
          ) : currentSpace ? (
            <div className="space-manage">
              <div className="space-members">
                <div className="space-members__head">
                  <h3>
                    <UsersIcon />
                    People with access
                  </h3>
                  <span className="space-members__count">
                    {currentSpace.members.length}
                  </span>
                </div>

                <ul className="space-member-list">
                  {currentSpace.members.map((member) => {
                    const memberIsOwner = member.id === currentSpace.ownerId;
                    const isYou = member.id === currentUserId;

                    return (
                      <li className="space-member" key={member.id}>
                        <span className="space-member__avatar" aria-hidden="true">
                          {member.username.charAt(0).toUpperCase()}
                        </span>
                        <span className="space-member__identity">
                          <span className="space-member__name">
                            @{member.username}
                            {isYou && (
                              <span className="space-member__you">you</span>
                            )}
                          </span>
                          {member.email && (
                            <span className="space-member__email">
                              {member.email}
                            </span>
                          )}
                        </span>

                        {memberIsOwner ? (
                          <span className="space-member__badge">Owner</span>
                        ) : isOwner ? (
                          <button
                            className="space-member__remove"
                            type="button"
                            onClick={() =>
                              handleRemoveMember(member.id, member.username)
                            }
                            disabled={busy}
                            aria-label={`Remove @${member.username} from ${currentSpace.name}`}
                          >
                            <CloseIcon />
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>

              {pendingRequests.length > 0 && (
                <div className="space-requests">
                  <div className="space-members__head">
                    <h3>
                      {isOwner ? "Requests to join" : "Pending requests"}
                    </h3>
                    <span className="space-members__count">
                      {pendingRequests.length}
                    </span>
                  </div>

                  <ul className="space-request-list">
                    {pendingRequests.map((request) => {
                      const isMine = request.requestedBy.id === currentUserId;

                      return (
                        <li className="space-request" key={request.id}>
                          <span
                            className="space-member__avatar"
                            aria-hidden="true"
                          >
                            {request.user.username.charAt(0).toUpperCase()}
                          </span>
                          <span className="space-member__identity">
                            <span className="space-member__name">
                              @{request.user.username}
                            </span>
                            <span className="space-member__email">
                              {request.user.email || "No email on file"}
                            </span>
                            <span className="space-request__by">
                              asked by @{request.requestedBy.username}
                              {isMine ? " (you)" : ""}
                            </span>
                          </span>

                          {isOwner ? (
                            <span className="space-request__actions">
                              <button
                                className="space-request__approve"
                                type="button"
                                onClick={() =>
                                  handleApprove(
                                    request.id,
                                    request.user.username,
                                  )
                                }
                                disabled={busy}
                              >
                                Approve
                              </button>
                              <button
                                className="space-request__reject"
                                type="button"
                                onClick={() => handleReject(request.id)}
                                disabled={busy}
                                aria-label={`Reject request for @${request.user.username}`}
                              >
                                <CloseIcon />
                              </button>
                            </span>
                          ) : isMine ? (
                            <button
                              className="space-request__cancel"
                              type="button"
                              onClick={() => handleReject(request.id)}
                              disabled={busy}
                            >
                              Cancel
                            </button>
                          ) : (
                            <span className="space-member__badge">
                              Owner review
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <form className="space-add" onSubmit={handleAddMember} noValidate>
                <label className="field">
                  <span className="field__label">
                    {isOwner
                      ? "Add by username or email"
                      : "Suggest someone by username or email"}
                  </span>
                  <input
                    className="field__input"
                    type="text"
                    name="memberIdentifier"
                    value={identifier}
                    onChange={(event) => {
                      setIdentifier(event.target.value);
                      if (error) setError("");
                      if (notice) setNotice("");
                    }}
                    maxLength={254}
                    placeholder="username or name@example.com"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    disabled={busy}
                  />
                </label>
                <button className="btn-save" type="submit" disabled={busy}>
                  {busy ? "Working…" : isOwner ? "Add" : "Request"}
                </button>
              </form>

              <p className="space-hint">
                {isOwner
                  ? "People you add can open this list immediately. Removing someone ends their access but keeps the tasks they worked on."
                  : "Members can suggest people, but the owner approves each request. You can cancel a request you sent."}
              </p>

              {myRequests.length > 0 && !isOwner && (
                <p className="space-hint">
                  You have {myRequests.length} request
                  {myRequests.length === 1 ? "" : "s"} waiting for the owner.
                </p>
              )}

              {notice && (
                <p className="space-notice space-notice--inline" role="status">
                  {notice}
                </p>
              )}

              {error && (
                <p className="space-error" role="alert">
                  {error}
                </p>
              )}

              <div className="space-manage__actions">
                {isOwner ? (
                  <button
                    className={`space-danger${confirmingDelete ? " is-confirming" : ""}`}
                    type="button"
                    onClick={handleDelete}
                    disabled={busy}
                  >
                    {confirmingDelete ? "Confirm delete list" : "Delete list"}
                  </button>
                ) : (
                  <button
                    className={`space-danger${confirmingLeave ? " is-confirming" : ""}`}
                    type="button"
                    onClick={handleLeave}
                    disabled={busy}
                  >
                    {confirmingLeave ? "Confirm leave list" : "Leave list"}
                  </button>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </dialog>
  );
}
