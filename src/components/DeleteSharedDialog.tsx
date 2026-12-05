import { useEffect, useRef, useState } from "react";
import type { SharedDeleteScope } from "../lib/storage";
import { CloseIcon, TrashIcon } from "./Icons";

interface DeleteSharedDialogProps {
  taskText: string;
  otherNames: string[];
  canRemoveBoth: boolean;
  onClose: () => void;
  onConfirm: (scope: SharedDeleteScope) => Promise<boolean>;
}

function describePeople(names: string[]): string {
  const mentioned = names.filter(Boolean).map((name) => `@${name}`);
  if (mentioned.length === 0) return "the other person";
  if (mentioned.length === 1) return mentioned[0];
  if (mentioned.length === 2) return `${mentioned[0]} and ${mentioned[1]}`;
  return `${mentioned.slice(0, -1).join(", ")}, and ${
    mentioned[mentioned.length - 1]
  }`;
}

export default function DeleteSharedDialog({
  taskText,
  otherNames,
  canRemoveBoth,
  onClose,
  onConfirm,
}: DeleteSharedDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [scope, setScope] = useState<SharedDeleteScope>("mine");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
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
  }, []);

  async function handleConfirm() {
    if (busy) return;
    setBusy(true);
    try {
      const done = await onConfirm(scope);
      if (done) onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      className="history-dialog delete-shared-dialog"
      ref={dialogRef}
      aria-labelledby="deleteSharedTitle"
      aria-describedby="deleteSharedText"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current && !busy) onClose();
      }}
    >
      <section className="history-panel delete-shared-panel">
        <header className="history-panel__header">
          <div>
            <p className="eyebrow">Shared task</p>
            <h2 id="deleteSharedTitle">Remove this task?</h2>
            <p className="history-panel__subtitle" id="deleteSharedText">
              “{taskText}” is shared with {describePeople(otherNames)}. Choose
              what should be removed.
            </p>
          </div>
          <button
            className="icon-btn"
            type="button"
            ref={closeButtonRef}
            onClick={onClose}
            disabled={busy}
            aria-label="Cancel removing shared task"
          >
            <CloseIcon />
          </button>
        </header>

        <div className="history-panel__body delete-shared__body">
          <div className="delete-shared__options" role="radiogroup" aria-label="What to remove">
            <label
              className={`delete-shared__option${scope === "mine" ? " is-selected" : ""}`}
            >
              <input
                type="radio"
                name="deleteSharedScope"
                value="mine"
                checked={scope === "mine"}
                onChange={() => setScope("mine")}
                disabled={busy}
              />
              <span className="delete-shared__option-copy">
                <strong>Only my list</strong>
                <small>
                  Your copy is removed and the share ends.{" "}
                  {describePeople(otherNames)}{" "}
                  {otherNames.length === 1 ? "keeps" : "keep"} their own
                  {otherNames.length === 1 ? " copy" : " copies"}.
                </small>
              </span>
            </label>

            {canRemoveBoth && (
              <label
                className={`delete-shared__option${scope === "all" ? " is-selected" : ""}`}
              >
                <input
                  type="radio"
                  name="deleteSharedScope"
                  value="all"
                  checked={scope === "all"}
                  onChange={() => setScope("all")}
                  disabled={busy}
                />
                <span className="delete-shared__option-copy">
                  <strong>
                    {otherNames.length > 1
                      ? "Everyone's lists"
                      : "Both people's lists"}
                  </strong>
                  <small>
                    The task is removed for everyone and the share ends. This
                    cannot be undone.
                  </small>
                </span>
              </label>
            )}
          </div>
        </div>

        <footer className="history-panel__footer">
          <p className="delete-shared__hint">
            Completion always stays separate, whatever you remove.
          </p>
          <div className="delete-shared__actions">
            <button
              className="btn-ghost"
              type="button"
              ref={cancelButtonRef}
              onClick={onClose}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              className="btn-danger"
              type="button"
              onClick={() => void handleConfirm()}
              disabled={busy}
            >
              <TrashIcon />
              {busy ? "Removing…" : "Remove"}
            </button>
          </div>
        </footer>
      </section>
    </dialog>
  );
}
