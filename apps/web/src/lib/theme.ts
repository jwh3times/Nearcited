import { useEffect, useState } from "react";

export type Theme = "light" | "dark";
/** What the account menu offers: follow the device, or hold one theme whatever it says. */
export type ThemeChoice = "device" | Theme;

export const THEME_CHOICES: readonly { choice: ThemeChoice; label: string }[] = [
  { choice: "device", label: "Device" },
  { choice: "light", label: "Light" },
  { choice: "dark", label: "Dark" },
];

/** `index.html` reads the same key before the first paint. */
const KEY = "nearcited:theme";

/** A stored Light or Dark. Anything else, nothing included, is Device. */
export function choiceFrom(stored: string | null): ThemeChoice {
  return stored === "light" || stored === "dark" ? stored : "device";
}

/** What is kept for a choice: Device is kept as no choice at all. */
export function storedValue(choice: ThemeChoice): Theme | null {
  return choice === "device" ? null : choice;
}

/**
 * The root's theme attribute for a choice. Device sets none, so the stylesheet's
 * `prefers-color-scheme` block decides, and goes on deciding when the device changes.
 */
export function themeAttribute(choice: ThemeChoice): Theme | null {
  return storedValue(choice);
}

function stored(): ThemeChoice {
  try {
    return choiceFrom(window.localStorage.getItem(KEY));
  } catch {
    // Storage can be blocked. The choice then lasts for the visit.
    return "device";
  }
}

function keep(choice: ThemeChoice) {
  try {
    const value = storedValue(choice);
    if (value === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, value);
  } catch {}
}

/** The theme choice and a way to change it. The choice is kept in this browser. */
export function useTheme(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const [choice, setChoice] = useState<ThemeChoice>(stored);

  useEffect(() => {
    const attribute = themeAttribute(choice);
    if (attribute === null) delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = attribute;
  }, [choice]);

  const choose = (next: ThemeChoice) => {
    keep(next);
    setChoice(next);
  };
  return [choice, choose];
}
