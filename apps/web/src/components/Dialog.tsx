import { type ReactNode, useEffect, useId, useRef } from "react";
import type { Ask } from "../lib/dialog";

interface DialogProps {
  /** Whether the dialog is showing. The page that opens it closes it, from `onConfirm` or `onCancel`. */
  open: boolean;
  /** The question, as today's wording asks it. */
  title: string;
  /** The sentence or sentences under the question. */
  children: ReactNode;
  /** The action's own label, never "OK" or "Yes". */
  confirm: string;
  /** The button that backs out: "Cancel", unless today's wording names it otherwise. */
  dismiss?: string;
  /** False while the step cannot go ahead yet, such as before a name is typed out. */
  ready?: boolean;
  /** A step that removes or stops something: its button is drawn as one. */
  destructive?: boolean;
  /** While the step runs: the confirm button waits. */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * A question the owner answers before a step goes ahead, in place of the browser's own confirm.
 * Focus lands on the button that backs out, so pressing Enter by reflex backs out rather than
 * acting, and so does Escape. It is the browser's modal dialog underneath, which keeps focus
 * inside it and the page behind it out of reach while it is open.
 */
export function Dialog({
  open,
  title,
  children,
  confirm,
  dismiss = "Cancel",
  ready = true,
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal();
      cancel.current?.focus();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      // Escape closes the browser's dialog by itself. While the page still has it open, that
      // was the owner backing out.
      onClose={() => {
        if (open) onCancel();
      }}
    >
      <h2 id={`${id}-title`}>{title}</h2>
      <div id={`${id}-body`} className="dialog-body">
        {children}
      </div>
      <div className="dialog-buttons">
        <button ref={cancel} type="button" className="secondary" onClick={onCancel}>
          {dismiss}
        </button>
        <button
          type="button"
          className={destructive ? "danger" : undefined}
          disabled={busy || !ready}
          onClick={onConfirm}
        >
          {confirm}
        </button>
      </div>
    </dialog>
  );
}

/**
 * A step's question, asked in the page's dialog before the step goes ahead. Either answer closes
 * it; only the step's own button goes ahead.
 */
export function Asking({
  ask,
  open,
  destructive,
  onClose,
  onConfirm,
}: {
  ask: Ask;
  open: boolean;
  destructive?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open={open}
      title={ask.title}
      confirm={ask.confirm}
      destructive={destructive}
      onConfirm={() => {
        onClose();
        onConfirm();
      }}
      onCancel={onClose}
    >
      <p>{ask.body}</p>
    </Dialog>
  );
}
