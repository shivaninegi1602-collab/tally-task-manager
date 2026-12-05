import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import {
  addContact,
  ApiError,
  removeContact,
  type SpaceMember,
} from "../lib/api";
import { CloseIcon, PersonIcon } from "./Icons";

interface PeopleDialogProps {
  contacts: SpaceMember[];
  onClose?: () => void;
  onAdded: (contact: SpaceMember) => void;
  onRemoved: (contactId: string) => void;
  inline?: boolean;
}

export default function PeopleDialog({
  contacts,
  onClose,
  onAdded,
  onRemoved,
  inline = false,
}: PeopleDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [identifier, setIdentifier] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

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

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const value = identifier.trim();
    if (!value) {
      setError("Enter a username or email address.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");

    try {
      const contact = await addContact(value);
      onAdded(contact);
      setIdentifier("");
      setNotice(`@${contact.username} is saved in your people.`);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Couldn’t save that person right now.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(contact: SpaceMember) {
    if (busy) return;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await removeContact(contact.id);
      onRemoved(contact.id);
      setNotice(`@${contact.username} was removed from your people.`);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Couldn’t remove that person right now.",
      );
    } finally {
      setBusy(false);
    }
  }

  const content = (
    <>
      <header className="history-panel__header">
        <div>
          <p className="eyebrow">Personal sharing</p>
          <h2 id="peopleTitle">Saved people</h2>
          <p className="history-panel__subtitle" id="peopleSubtitle">
            Keep the people you share tasks with close at hand. You can still
            share with any other Tally account by username or email.
          </p>
        </div>
        {!inline && (
          <button
            className="icon-btn"
            type="button"
            ref={closeButtonRef}
            onClick={onClose}
            aria-label="Close saved people"
          >
            <CloseIcon />
          </button>
        )}
      </header>

      <div className="history-panel__body people-panel__body">
        {contacts.length === 0 ? (
          <p className="people-empty">
            No saved people yet. Add someone below, or share a task with them
            and choose to save them automatically.
          </p>
        ) : (
          <ul className="people-list">
            {contacts.map((contact) => (
              <li className="person" key={contact.id}>
                <span className="person__avatar" aria-hidden="true">
                  {contact.username.charAt(0).toUpperCase()}
                </span>
                <span className="person__identity">
                  <span className="person__name">@{contact.username}</span>
                  {contact.email && (
                    <span className="person__email">{contact.email}</span>
                  )}
                </span>
                <button
                  className="person__remove"
                  type="button"
                  onClick={() => handleRemove(contact)}
                  disabled={busy}
                  aria-label={`Remove @${contact.username} from saved people`}
                >
                  <CloseIcon />
                </button>
              </li>
            ))}
          </ul>
        )}

        <form className="people-add" onSubmit={handleAdd} noValidate>
          <label className="field">
            <span className="field__label">Add by username or email</span>
            <span className="people-add__row">
              <input
                className="field__input"
                type="text"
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
              <button className="btn-save" type="submit" disabled={busy}>
                <PersonIcon />
                {busy ? "Saving…" : "Save person"}
              </button>
            </span>
          </label>
        </form>

        {notice && (
          <p className="people-notice" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="people-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </>
  );

  if (inline) {
    return (
      <section className="history-panel people-panel people-panel--inline">
        {content}
      </section>
    );
  }

  return (
    <dialog
      className="history-dialog people-dialog"
      ref={dialogRef}
      onClick={handleBackdropClick}
      aria-labelledby="peopleTitle"
      aria-describedby="peopleSubtitle"
      onCancel={(event) => {
        event.preventDefault();
        onClose?.();
      }}
    >
      <section className="history-panel people-panel">{content}</section>
    </dialog>
  );
}
