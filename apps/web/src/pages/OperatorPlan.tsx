import {
  ALLOWANCE_KINDS,
  allowanceErrors,
  allowancesAsText,
  allowancesFromText,
  type Organization,
  type OrganizationLimits,
  OrganizationLimitsSchema,
  surfaceWithTier,
  tierOf,
} from "@nearcited/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { AllowanceFields } from "../components/AllowanceFields";
import { ErrorNote } from "../components/ErrorNote";
import { Field } from "../components/Field";
import { api } from "../lib/api";
import { useFormErrors } from "../lib/form";
import { listOf } from "../lib/format";

/** The limits that are a number each. The allowances are a set, and have fields of their own. */
type NumberLimit = Exclude<keyof OrganizationLimits, "allowances">;

const FIELDS: { name: NumberLimit; label: string; hint: string }[] = [
  { name: "max_locations", label: "Locations", hint: "How many it may have." },
  {
    name: "max_queries_per_location",
    label: "Prompts and keywords per location",
    hint: "Retired ones do not count.",
  },
  {
    name: "max_manual_scans_per_month",
    label: "Scans run by hand per month",
    hint: "Across the organization, in a calendar month (UTC).",
  },
  { name: "scan_every_days", label: "Days between scheduled scans", hint: "1 is daily." },
];

const asText = (organization: Organization) =>
  Object.fromEntries(FIELDS.map(({ name }) => [name, String(organization[name])])) as Record<
    NumberLimit,
    string
  >;

/** An empty field is not zero: it is nothing, and the schema says so. */
const asNumbers = (text: Record<NumberLimit, string>) =>
  Object.fromEntries(
    FIELDS.map(({ name }) => [name, text[name].trim() === "" ? Number.NaN : Number(text[name])]),
  ) as Record<NumberLimit, number>;

/**
 * What a customer's plan allows, and the one form on their account the operator may send. The
 * database records each change (docs/adr/0005-the-operator-changes-limits-through-one-function.md).
 */
export function OperatorPlan({ organization }: { organization: Organization }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState(() => asText(organization));
  const [allowanceText, setAllowanceText] = useState(() =>
    allowancesAsText(organization.allowances),
  );
  const allowances = allowancesFromText(allowanceText);
  const limits: OrganizationLimits = { ...asNumbers(text), allowances };
  const form$ = useFormErrors(OrganizationLimitsSchema, limits);
  const save = useMutation({
    mutationFn: () => api.setOrganizationLimits(organization.id, limits),
    onSuccess: async (saved) => {
      setText(asText(saved));
      setAllowanceText(allowancesAsText(saved.allowances));
      queryClient.setQueryData(["operator-organization", organization.id], saved);
      // The operator's own list of organizations shows these limits too.
      await queryClient.invalidateQueries({ queryKey: ["operator-overview"] });
    },
  });
  const unchanged =
    FIELDS.every(({ name }) => limits[name] === organization[name]) &&
    Object.keys(allowanceText).every((kind) => allowances[kind] === organization.allowances[kind]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (form$.check()) save.mutate();
  }

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <p className="small muted">{organization.name}</p>
          <h1>Plan and limits</h1>
        </div>
      </div>

      <div className="op-pair">
        <form
          onSubmit={submit}
          className="card op-card op-limits"
          aria-labelledby="op-limits-title"
          noValidate
        >
          <div className="op-head">
            <h2 id="op-limits-title">Limits</h2>
            <p className="op-sub">
              Lowering a limit removes nothing. It only stops more being added, and a schedule
              change takes effect at the next daily run.
            </p>
          </div>
          <div className="op-fields">
            {FIELDS.map(({ name, label, hint }) => (
              <Field
                key={name}
                label={label}
                hint={hint}
                inputMode="numeric"
                required
                value={text[name]}
                error={form$.error(name)}
                onBlur={() => form$.touch(name)}
                onChange={(event) => {
                  setText({ ...text, [name]: event.target.value });
                  save.reset();
                }}
              />
            ))}
          </div>
          {Object.keys(ALLOWANCE_KINDS).length > 0 && <h3>Allowances</h3>}
          <AllowanceFields
            text={allowanceText}
            errors={form$.error("allowances") ? allowanceErrors(allowances) : undefined}
            onBlur={() => form$.touch("allowances")}
            onChange={(typed) => {
              setAllowanceText(typed);
              save.reset();
            }}
          />
          <div className="op-save">
            <button type="submit" disabled={save.isPending || unchanged}>
              {save.isPending ? "Saving" : "Save limits"}
            </button>
            <p className="small muted">
              Each change is recorded with who made it and what it replaced.
            </p>
          </div>
          {save.isSuccess && (
            <p className="set-saved" role="status">
              <span aria-hidden="true">✓ </span>Saved.
            </p>
          )}
          <ErrorNote error={save.error} />
        </form>

        <section className="card op-card op-side" aria-labelledby="op-fixed-title">
          <h2 id="op-fixed-title" className="op-side-title">
            Not changed here
          </h2>
          <dl className="op-facts">
            <dt>Checked on</dt>
            <dd>
              {organization.surfaces
                ? listOf(
                    organization.surfaces.map((surface) =>
                      surfaceWithTier(surface, tierOf(organization, surface)),
                    ),
                  )
                : "Everything that is set up"}
            </dd>
            <dt>Sample data</dt>
            <dd>{organization.is_test ? "Yes, a test organization" : "No"}</dd>
          </dl>
        </section>
      </div>
    </main>
  );
}
