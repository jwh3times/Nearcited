import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import type { Ask } from "../lib/dialog";
import { Asking } from "./Dialog";
import { ErrorNote } from "./ErrorNote";

/** What the operator reads about review requests. A step on either may change both. */
export const SUSPENSIONS = ["operator-review-suspensions"];
export const MONITOR = ["operator-review-monitor"];

/** One recorded step of the operator's, with its error under what asked for it. */
export function useStep<Change, Result>(
  mutationFn: (change: Change) => Promise<Result>,
  destructive: (change: Change) => boolean,
): {
  busy: boolean;
  /** Takes it at once. */
  take: (change: Change) => void;
  /** Asks first. */
  ask: (ask: Ask, change: Change) => void;
  result: Result | undefined;
  dialog: ReactNode;
} {
  const client = useQueryClient();
  const [asking, setAsking] = useState<{ ask: Ask; change: Change } | null>(null);
  const step = useMutation({
    mutationFn,
    onSettled: () =>
      Promise.all([SUSPENSIONS, MONITOR].map((queryKey) => client.invalidateQueries({ queryKey }))),
  });
  return {
    busy: step.isPending,
    take: step.mutate,
    ask: (ask, change) => setAsking({ ask, change }),
    result: step.data,
    dialog: (
      <>
        <ErrorNote error={step.error} />
        {asking && (
          <Asking
            open
            ask={asking.ask}
            destructive={destructive(asking.change)}
            onClose={() => setAsking(null)}
            onConfirm={() => step.mutate(asking.change)}
          />
        )}
      </>
    ),
  };
}
