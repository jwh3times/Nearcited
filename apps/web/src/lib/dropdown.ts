import { type MouseEvent, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";

/**
 * Open and shut state for a part of the app bar that opens below its button: the location
 * switcher and the account menu. It shuts on Escape (focus going back to the button), on a press
 * or focus anywhere outside it, and when one of its links is pressed, even one to the page
 * already open. Its items are ordinary links and buttons, reached with Tab.
 */
export function useDropdown() {
  const [open, setOpen] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { pathname, search } = useLocation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: the page changing is the trigger
  useEffect(() => setOpen(false), [pathname, search]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!area.current?.contains(event.target as Node)) setOpen(false);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open]);
  return {
    open,
    area,
    button,
    toggle: () => setOpen((now) => !now),
    /** For the panel's onClick: a link pressed inside it shuts it. */
    closeOnLink: (event: MouseEvent) => {
      if ((event.target as Element).closest("a")) setOpen(false);
    },
  };
}
