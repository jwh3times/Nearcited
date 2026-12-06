import {
  isGoogle,
  type LocationDetail,
  type Organization,
  QUERY_KIND_LABELS,
  type QueryKind,
  TrackedQueryInputSchema,
} from "@nearcited/shared";
import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { api } from "../lib/api";
import { useFormErrors } from "../lib/form";
import { googlePointLine, startingKind, wantsGoogleKeyword } from "../lib/location";
import { inShort, tiledSurfaces } from "../lib/prompt-tiles";
import { noScoreReason } from "../lib/summary";
import { ErrorNote } from "./ErrorNote";
import { Field } from "./Field";
import { PromptGrid } from "./PromptGrid";
import { SurfaceTiles } from "./SurfaceTiles";

interface PromptsTabProps {
  detail: LocationDetail;
  organization: Organization | undefined;
  /** True where the results are generated: in mock mode, or for a test organization. */
  generated: boolean;
  /** True while the operator is reading a customer's account, where nothing is changed. */
  readOnly: boolean;
  onChanged: () => unknown;
}

/** A location's Prompts tab: where it is named for each prompt and keyword, and adding them. */
export function PromptsTab({
  detail,
  organization,
  generated,
  readOnly,
  onChanged,
}: PromptsTabProps) {
  const { location, queries, latest_scan: scan, window: scanWindow, surfaces } = detail;
  const setQueryActive = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => api.setQueryActive(id, active),
    onSuccess: onChanged,
  });
  const active = queries.filter((query) => query.is_active);
  const results = scan?.status === "succeeded" ? scan.results : [];
  const checksGoogle = surfaces.some(isGoogle);

  const tiled = tiledSurfaces(scanWindow, surfaces);
  // With nothing counted there is no sentence to make, and the reason there is no score stands in.
  const summary = inShort(scanWindow, tiled) ?? noScoreReason(scanWindow);

  return (
    <div className="prompts">
      <div className="prompts-head">
        <h2>Where you're named</h2>
        {summary && <p className="prompts-sub">{summary}</p>}
      </div>
      {tiled.length > 0 && <SurfaceTiles window={scanWindow} surfaces={tiled} />}
      {active.length === 0 ? (
        <p className="lede">
          Nothing to check yet. Add a prompt someone would ask an assistant, or a keyword they would
          search on Google, then run a scan.
        </p>
      ) : (
        <PromptGrid
          queries={active}
          results={results}
          window={scanWindow}
          surfaces={surfaces}
          onRetire={
            readOnly
              ? undefined
              : (queryId) => setQueryActive.mutate({ id: queryId, active: false })
          }
        />
      )}
      <ErrorNote error={setQueryActive.error} />
      {/* Generated results are checked from nowhere, so there is no point to speak of. */}
      {checksGoogle && !generated && <p className="small muted">{googlePointLine(location)}</p>}
      {wantsGoogleKeyword(surfaces, queries) && (
        <p className="small">
          Your plan includes Google results, but this location has no Google keyword. Add one to see
          where you show on Google's map pack, its organic results, its AI Overview and AI Mode.
        </p>
      )}
      {!readOnly && (
        <section className="card prompts-card" aria-labelledby="prompts-add">
          <h3 id="prompts-add">Add a prompt or keyword</h3>
          <AddQuery
            locationId={location.id}
            onAdded={onChanged}
            used={active.length}
            allowed={organization?.max_queries_per_location}
            startWith={startingKind(surfaces, queries)}
          />
        </section>
      )}
    </div>
  );
}

function AddQuery({
  locationId,
  onAdded,
  used,
  allowed,
  startWith,
}: {
  locationId: string;
  onAdded: () => unknown;
  /** Active prompts on this location, and how many its organization allows. */
  used: number;
  allowed: number | undefined;
  /** The kind the form starts on. */
  startWith: QueryKind;
}) {
  // The database enforces the limit. This only saves a round trip and says why.
  const atLimit = allowed !== undefined && used >= allowed;
  const [kind, setKind] = useState<QueryKind>(startWith);
  const [text, setText] = useState("");
  const create = useMutation({
    mutationFn: () => api.createQuery(locationId, { kind, text }),
    onSuccess: () => {
      setText("");
      form$.reset();
      return onAdded();
    },
  });

  const form$ = useFormErrors(TrackedQueryInputSchema, { kind, text });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (form$.check()) create.mutate();
  }

  return (
    <>
      <form onSubmit={submit} className="add-row" noValidate>
        <label>
          Type
          <select value={kind} onChange={(event) => setKind(event.target.value as QueryKind)}>
            {(Object.keys(QUERY_KIND_LABELS) as QueryKind[]).map((value) => (
              <option key={value} value={value}>
                {QUERY_KIND_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <div className="grow">
          <Field
            label={kind === "ai_prompt" ? "Prompt" : "Keyword"}
            required
            maxLength={300}
            value={text}
            error={form$.error("text")}
            placeholder={
              kind === "ai_prompt"
                ? "What would a customer ask? e.g. Who makes the best pizza in Raleigh?"
                : "pizza near me"
            }
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <button
          type="submit"
          className="outline fill-narrow"
          disabled={create.isPending || atLimit}
        >
          {kind === "ai_prompt" ? "Add prompt" : "Add keyword"}
        </button>
        {allowed !== undefined && (
          <span className="mono">
            {used} of {allowed} used{atLimit && ". Retire one to add another."}
          </span>
        )}
      </form>
      <ErrorNote error={create.error} />
    </>
  );
}
