import { useEffect, useRef, type MouseEvent } from "react";
import type {
  AuthUser,
  LearningSnapshot,
  ThemePreference,
} from "../lib/api";
import ThemeSwitch from "./ThemeSwitch";
import { CloseIcon, GoogleIcon, LogoutIcon } from "./Icons";

interface ProfileStats {
  open: number;
  done: number;
  history: number;
  lists: number;
  people: number;
}

interface ProfileDialogProps {
  user: AuthUser;
  theme: ThemePreference;
  stats: ProfileStats;
  signingOut: boolean;
  learning: LearningSnapshot | null;
  learningBusy: boolean;
  learningError: string;
  onThemeChange: (theme: ThemePreference) => void;
  onLearningConsent: (consent: boolean) => void;
  onDeleteLearning: () => void;
  onExportLearning: () => void;
  onClose: () => void;
  onSignOut: () => void;
}

const memberSinceFormatter = new Intl.DateTimeFormat(undefined, {
  month: "long",
  day: "numeric",
  year: "numeric",
});

function formatMemberSince(createdAt: number): string {
  if (!createdAt) return "Recently joined";
  return memberSinceFormatter.format(new Date(createdAt));
}

export default function ProfileDialog({
  user,
  theme,
  stats,
  signingOut,
  learning,
  learningBusy,
  learningError,
  onThemeChange,
  onLearningConsent,
  onDeleteLearning,
  onExportLearning,
  onClose,
  onSignOut,
}: ProfileDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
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
  }, []);

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) {
      onClose();
    }
  }

  const initial = user.username.charAt(0).toUpperCase();
  const learningOn = user.learningConsent === true;
  const learningSamples = learning?.personal?.total ?? 0;

  return (
    <dialog
      ref={dialogRef}
      className="history-dialog profile-dialog"
      aria-labelledby="profileTitle"
      aria-describedby="profileSubtitle"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={handleBackdropClick}
    >
      <section className="history-panel profile-panel">
        <header className="history-panel__header">
          <div>
            <p className="eyebrow">Your account</p>
            <h2 id="profileTitle">Profile</h2>
            <p className="history-panel__subtitle" id="profileSubtitle">
              The details and activity saved for this Tally account.
            </p>
          </div>
          <button
            ref={closeButtonRef}
            className="icon-btn"
            type="button"
            onClick={onClose}
            aria-label="Close profile"
          >
            <CloseIcon />
          </button>
        </header>

        <div className="history-panel__body profile-panel__body">
          <div className="profile-hero">
            <span className="profile-avatar" aria-hidden="true">
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                />
              ) : (
                initial
              )}
            </span>
            <div className="profile-hero__copy">
              <p className="profile-hero__name">@{user.username}</p>
              <p className="profile-hero__email">{user.email}</p>
              <span
                className={`profile-provider${
                  user.googleConnected ? " is-google" : ""
                }`}
              >
                {user.googleConnected ? <GoogleIcon /> : null}
                {user.googleConnected ? "Google account" : "Tally account"}
              </span>
            </div>
          </div>

          <div className="profile-stats" aria-label="Account activity">
            <div className="profile-stat">
              <span className="profile-stat__value">{stats.open}</span>
              <span className="profile-stat__label">Open</span>
            </div>
            <div className="profile-stat">
              <span className="profile-stat__value">{stats.done}</span>
              <span className="profile-stat__label">Done</span>
            </div>
            <div className="profile-stat">
              <span className="profile-stat__value">{stats.history}</span>
              <span className="profile-stat__label">In history</span>
            </div>
            <div className="profile-stat">
              <span className="profile-stat__value">{stats.lists}</span>
              <span className="profile-stat__label">Shared lists</span>
            </div>
            <div className="profile-stat">
              <span className="profile-stat__value">{stats.people}</span>
              <span className="profile-stat__label">Saved people</span>
            </div>
          </div>

          <dl className="profile-info">
            <div className="profile-info__row">
              <dt>Username</dt>
              <dd>@{user.username}</dd>
            </div>
            <div className="profile-info__row">
              <dt>Email</dt>
              <dd>{user.email}</dd>
            </div>
            <div className="profile-info__row">
              <dt>Member since</dt>
              <dd>{formatMemberSince(user.createdAt)}</dd>
            </div>
            <div className="profile-info__row">
              <dt>Sign-in</dt>
              <dd>
                {user.googleConnected
                  ? "Google or email and password when available"
                  : "Username or email and password"}
              </dd>
            </div>
          </dl>

          <div className="profile-appearance">
            <div>
              <p className="profile-appearance__title">Appearance</p>
              <p className="profile-appearance__hint">
                Saved for this account on every browser.
              </p>
            </div>
            <ThemeSwitch value={theme} onChange={onThemeChange} />
          </div>

          <div className="profile-learning">
            <div className="profile-learning__head">
              <p className="profile-appearance__title">Smarter forecasts</p>
              <span
                className={`learning-status${learningOn ? " is-on" : ""}`}
              >
                {learningOn ? "On" : "Off"}
              </span>
            </div>
            <p className="profile-appearance__hint">
              Tally learns from your finished and moved tasks to improve dates,
              chances, and suggestions. Your titles and notes stay private.
            </p>
            <p className="profile-learning__detail">
              {learningOn
                ? `Learned from ${learningSamples} of your tasks. ${
                    learning?.sharedAvailable
                      ? `Using common patterns from ${learning.contributors} people.`
                      : "Common patterns appear once at least 3 people agree."
                  }`
                : "Learning is off. Tally uses its standard forecast only."}
            </p>
            {learningError && (
              <p className="form-error" role="alert">
                {learningError}
              </p>
            )}
            <div className="profile-learning__actions">
              {learningOn ? (
                <>
                  <button
                    className="btn-ghost"
                    type="button"
                    onClick={onExportLearning}
                    disabled={learningBusy || learningSamples === 0}
                  >
                    Download my data
                  </button>
                  <button
                    className="btn-ghost"
                    type="button"
                    onClick={onDeleteLearning}
                    disabled={learningBusy}
                  >
                    Delete data &amp; stop
                  </button>
                </>
              ) : (
                <button
                  className="btn-save"
                  type="button"
                  onClick={() => onLearningConsent(true)}
                  disabled={learningBusy}
                >
                  Turn on learning
                </button>
              )}
            </div>
          </div>
        </div>

        <footer className="profile-panel__footer">
          <p className="profile-panel__note">
            Signed in on this browser for 30 days.
          </p>
          <button
            className="profile-signout"
            type="button"
            onClick={onSignOut}
            disabled={signingOut}
          >
            <LogoutIcon />
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </footer>
      </section>
    </dialog>
  );
}
