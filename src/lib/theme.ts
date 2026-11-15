import { isThemePreference, type ThemePreference } from "./api";

export const THEME_STORAGE_KEY = "tally.theme";

const THEME_COLORS: Record<"light" | "dark", string> = {
  light: "#f4efe6",
  dark: "#100f15",
};

const darkQuery = "(prefers-color-scheme: dark)";

export function prefersDark(): boolean {
  try {
    return window.matchMedia(darkQuery).matches;
  } catch {
    return false;
  }
}

export function readCachedTheme(): ThemePreference {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(value) ? value : "system";
  } catch {
    return "system";
  }
}

export function cacheTheme(theme: ThemePreference): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // The server copy still remembers the choice after sign-in.
  }
}

/** Resolves a preference such as "system" to the theme actually shown. */
export function resolveTheme(theme: ThemePreference): "light" | "dark" {
  if (theme === "light" || theme === "dark") return theme;
  return prefersDark() ? "dark" : "light";
}

export function applyTheme(theme: ThemePreference): void {
  const resolved = resolveTheme(theme);
  const root = document.documentElement;

  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;

  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = THEME_COLORS[resolved];
}

/** Calls back whenever the operating-system theme changes. */
export function watchSystemTheme(onChange: () => void): () => void {
  let media: MediaQueryList;
  try {
    media = window.matchMedia(darkQuery);
  } catch {
    return () => undefined;
  }

  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
