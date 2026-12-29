# The web app's look

The project rules for how the web app is drawn: its colours, corners, type, focus and touch
targets, tables and dialogs. `AGENTS.md` "Rules" points here, and these bind as its own do: read
this file before changing `apps/web/src/styles.css` or how a component looks.

- **Every colour is a token.** The tokens are custom properties in `apps/web/src/styles.css`. The
  light set is on `:root`. The dark set is redefined under `:root[data-theme="dark"]`, and again
  under `@media (prefers-color-scheme: dark)` for `:root:not([data-theme])`, a device in dark mode
  with no theme chosen. The two dark blocks hold the same values: change both or neither. A new
  colour is a new token defined in all three places, not a value written where it is used. Only
  the token blocks hold colour values. No component writes a hex value or any other colour value,
  in a `style` or anywhere else. A component may mix a token by a figure, as `RateCell` shades
  `var(--ok)` by its rate. One exception: the QR code's black and white in
  `apps/web/src/lib/asking.ts` (`CODE`), which a canvas needs as values.
- **Exactly six radii:** 6, 8, 11, 16, 20 and 24 px, as `--r-xs`, `--r-sm`, `--r-md`, `--r-lg`,
  `--r-xl` and `--r-2xl`. Chips, badges and the highlighter take 6, cells and small blocks 8,
  buttons and fields 11, tiles 16, cards and dialogs 20, heroes 24. A round mark (a dot, an
  avatar) is a circle (`50%`). Nothing else has a corner.
- **Type.** Inter (`--sans`) for text. Manrope (`--display`) for headings and big numbers: scores,
  amounts, numerals.
- **The focus ring.** Every interactive element shows a 2px solid `--ink` outline, offset 2px,
  when focused from the keyboard (`:focus-visible`). Never remove it or hide it under
  `outline: none`. Where the ring would not show, change only its colour or offset. It is
  `--onaccent` where the ground is the accent: the audit's footer (`.audit-cta`) and the
  Overview's Waiting for your yes card (`.ov-waiting`). It is drawn inside a location's tabs
  (offset -2px), whose edges, and the tab bar's scrolling edge, would clip it.
- **44px targets.** Buttons and fields are at least 44px tall. A smaller control gets a 44px
  height or hit area on a touch screen (`@media (pointer: coarse)`). A link inside a sentence is
  exempt.
- **Charts of figures** read out each point by pointer, touch and keyboard. Keep a table of
  the same figures available. Reserve room for the readout so it never shifts the page.
- **Tables stack.** A table of figures is built from `Labelled` cells
  (`apps/web/src/components/Labelled.tsx`), so it becomes a card per row at phone width.
- **The QR code is black on white in both themes, and only the review card prints.** A reader
  may not manage a light code on a dark ground. The card's colours are the `--card-*` tokens,
  which no theme redefines.
- **A confirmation is the `Dialog` component** (`apps/web/src/components/Dialog.tsx`), never the
  browser's `confirm()`. Its title is the question and its body is the sentence or sentences. The
  confirm button carries the action's own label, and the dismiss button reads "Cancel". Focus
  lands on the dismiss button, and Escape dismisses it without acting. One dialog keeps today's
  words instead: Close this account is titled so and dismissed with "Keep it" (its `dismiss`),
  because its wording moved in unchanged. A question whose body is one paragraph goes through
  `Asking`, beside it, given an `Ask` (`apps/web/src/lib/dialog.ts`). No call to the
  browser's `confirm()` is left in `apps/web/src`: add none.
