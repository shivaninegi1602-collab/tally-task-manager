import { useEffect, useState, type FormEvent } from "react";
import {
  ApiError,
  fetchAuthProviders,
  login,
  register,
  type AuthUser,
  type ThemePreference,
} from "../lib/api";
import ThemeSwitch from "./ThemeSwitch";
import { CheckIcon, GoogleIcon } from "./Icons";

interface AuthScreenProps {
  notice: string;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  onAuthenticated: (user: AuthUser) => void;
}

type Mode = "login" | "register";

const USERNAME_PATTERN = /^[a-z0-9][a-z0-9_-]{2,23}$/;

export default function AuthScreen({
  notice,
  theme,
  onThemeChange,
  onAuthenticated,
}: AuthScreenProps) {
  const [mode, setMode] = useState<Mode>("login");
  const [identifier, setIdentifier] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [googleReady, setGoogleReady] = useState<boolean | null>(null);

  const isRegister = mode === "register";

  useEffect(() => {
    let cancelled = false;

    fetchAuthProviders()
      .then((providers) => {
        if (!cancelled) setGoogleReady(providers.google);
      })
      .catch(() => {
        // The button still works if the provider check itself fails.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  function handleGoogleSignIn() {
    if (submitting) return;

    if (googleReady === false) {
      setError(
        "Google sign-in isn't configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env, then restart the app.",
      );
      return;
    }

    setError("");
    setSubmitting(true);
    window.location.assign("/api/auth/google/start");
  }

  function switchMode() {
    setMode((current) => (current === "login" ? "register" : "login"));
    setPassword("");
    setConfirmPassword("");
    setError("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    if (isRegister) {
      const nextUsername = username.trim().toLowerCase();
      const nextEmail = email.trim();

      if (!nextUsername) {
        setError("Choose a username.");
        return;
      }

      if (!USERNAME_PATTERN.test(nextUsername)) {
        setError(
          "Usernames are 3–24 characters using letters, numbers, _ or -.",
        );
        return;
      }

      if (!nextEmail) {
        setError("Enter your email address.");
        return;
      }

      if (!password) {
        setError("Choose a password.");
        return;
      }

      if (password.length < 8) {
        setError("Password must be at least 8 characters.");
        return;
      }

      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }

      setSubmitting(true);
      setError("");

      try {
        const user = await register(nextUsername, nextEmail, password, theme);
        onAuthenticated(user);
      } catch (caught) {
        setError(
          caught instanceof ApiError
            ? caught.message
            : "Can't reach the local data server. Make sure `npm run dev` is running.",
        );
        setSubmitting(false);
      }
      return;
    }

    const nextIdentifier = identifier.trim();

    if (!nextIdentifier) {
      setError("Enter your username or email.");
      return;
    }

    if (!password) {
      setError("Enter your password.");
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      const user = await login(nextIdentifier, password);
      onAuthenticated(user);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Can't reach the local data server. Make sure `npm run dev` is running.",
      );
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="backdrop" aria-hidden="true">
        <span className="orb orb--peach" />
        <span className="orb orb--sage" />
        <span className="orb orb--sand" />
      </div>

      <main className="app app--auth">
        <header className="auth__top">
          <div className="auth__brand">
            <span className="brand__mark" aria-hidden="true">
              <CheckIcon />
            </span>
            <span className="brand__name">Tally</span>
          </div>
          <ThemeSwitch value={theme} onChange={onThemeChange} />
        </header>

        <section className="auth__intro" aria-labelledby="authTitle">
          <p className="eyebrow">
            {isRegister ? "A calmer way to get things done" : "Welcome back"}
          </p>
          <h1 className="auth__title" id="authTitle">
            {isRegister ? "Create your account" : "Sign in to your tasks"}
          </h1>
          <p className="auth__subtitle">
            {isRegister
              ? "Keep tasks private, or invite people to a shared list. Use Google above, or create a Tally account below."
              : "Your tasks, deadlines, and history are waiting. Sign in with Google or your Tally account."}
          </p>
        </section>

        {notice && !error && (
          <p className="auth__notice" role="status">
            {notice}
          </p>
        )}

        <div className="auth__social">
          <button
            className="auth__google"
            type="button"
            onClick={handleGoogleSignIn}
            disabled={submitting || googleReady === false}
          >
            <GoogleIcon />
            <span>Continue with Google</span>
          </button>
          {googleReady === false && (
            <p className="auth__google-hint">
              Google sign-in is ready to switch on once this server has Google
              OAuth credentials.
            </p>
          )}
        </div>

        <p className="auth__divider">
          <span>or use your Tally account</span>
        </p>

        <form className="auth__form" onSubmit={handleSubmit} noValidate>
          {isRegister ? (
            <label className="field">
              <span className="field__label">Username</span>
              <input
                className="field__input"
                type="text"
                name="username"
                autoComplete="username"
                inputMode="text"
                spellCheck={false}
                autoCapitalize="none"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                disabled={submitting}
                aria-describedby="usernameHint"
                autoFocus
              />
              <span className="auth__hint" id="usernameHint">
                3–24 characters. Letters, numbers, _ or -. People can share
                lists with you by username.
              </span>
            </label>
          ) : (
            <label className="field">
              <span className="field__label">Username or email</span>
              <input
                className="field__input"
                type="text"
                name="identifier"
                autoComplete="username"
                inputMode="text"
                spellCheck={false}
                autoCapitalize="none"
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
                disabled={submitting}
                autoFocus
              />
            </label>
          )}

          {isRegister && (
            <label className="field">
              <span className="field__label">Email</span>
              <input
                className="field__input"
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={submitting}
              />
            </label>
          )}

          <label className="field">
            <span className="field__label">Password</span>
            <input
              className="field__input"
              type="password"
              name="password"
              autoComplete={isRegister ? "new-password" : "current-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={submitting}
              aria-describedby={isRegister ? "passwordHint" : undefined}
            />
            {isRegister && (
              <span className="auth__hint" id="passwordHint">
                At least 8 characters.
              </span>
            )}
          </label>

          {isRegister && (
            <label className="field">
              <span className="field__label">Confirm password</span>
              <input
                className="field__input"
                type="password"
                name="confirmPassword"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                disabled={submitting}
              />
            </label>
          )}

          {error && (
            <p className="auth__error" role="alert">
              {error}
            </p>
          )}

          <button
            className="btn-save auth__submit"
            type="submit"
            disabled={submitting}
          >
            {submitting
              ? isRegister
                ? "Creating account…"
                : "Signing in…"
              : isRegister
                ? "Create account"
                : "Sign in"}
          </button>
        </form>

        <p className="auth__switch">
          {isRegister ? "Already have an account?" : "New to Tally?"}{" "}
          <button
            className="auth__link"
            type="button"
            onClick={switchMode}
            disabled={submitting}
          >
            {isRegister ? "Sign in" : "Create an account"}
          </button>
        </p>
      </main>
    </>
  );
}
