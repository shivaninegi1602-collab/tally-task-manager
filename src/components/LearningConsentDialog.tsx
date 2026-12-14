import { useEffect, useRef, type MouseEvent } from "react";

interface LearningConsentDialogProps {
  busy: boolean;
  error: string;
  onChoose: (consent: boolean) => void;
}

/**
 * Asked once, the first time someone uses Tally. The choice is saved on their
 * account; later changes happen in Profile, never by asking again on every visit.
 */
export default function LearningConsentDialog({
  busy,
  error,
  onChoose,
}: LearningConsentDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const declineRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!dialog.open) dialog.showModal();
    document.body.classList.add("is-modal-open");
    declineRef.current?.focus({ preventScroll: true });

    return () => {
      document.body.classList.remove("is-modal-open");
      if (dialog.open) dialog.close();
    };
  }, []);

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    // A choice is required, so clicking outside must not silently refuse.
    if (event.target === dialogRef.current) {
      dialogRef.current?.showModal();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="history-dialog learning-dialog"
      aria-labelledby="learningTitle"
      aria-describedby="learningDescription"
      onCancel={(event) => event.preventDefault()}
      onClick={handleBackdropClick}
    >
      <section className="history-panel learning-panel">
        <header className="history-panel__header">
          <div>
            <p className="eyebrow">One quick choice</p>
            <h2 id="learningTitle">Help Tally learn?</h2>
            <p className="history-panel__subtitle" id="learningDescription">
              Tally can use what happens to your tasks to make forecasts better
              for you over time.
            </p>
          </div>
        </header>

        <div className="history-panel__body learning-panel__body">
          <ul className="learning-points">
            <li>
              Tally learns which dates move, how far they move, and which
              priorities finish on time.
            </li>
            <li>
              Your titles and notes stay yours. Nobody else can read them, and
              they are never included in shared patterns.
            </li>
            <li>
              When enough people agree, Tally also learns common patterns from
              anonymous counts. You can change this or delete the saved data in
              Profile at any time.
            </li>
          </ul>

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <footer className="history-panel__footer learning-panel__footer">
          <button
            ref={declineRef}
            className="btn-ghost"
            type="button"
            onClick={() => onChoose(false)}
            disabled={busy}
          >
            No thanks
          </button>
          <button
            className="btn-save"
            type="button"
            onClick={() => onChoose(true)}
            disabled={busy}
          >
            {busy ? "Saving…" : "Yes, help Tally learn"}
          </button>
        </footer>
      </section>
    </dialog>
  );
}
