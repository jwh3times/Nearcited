import {
  type BusinessDecision,
  BusinessDecisionSchema,
  type BusinessReview,
  type Location,
} from "@nearcited/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api";
import { reviewRequestsKey } from "../lib/review-requests";
import { Asking } from "./Dialog";
import { ErrorNote } from "./ErrorNote";
import { Field } from "./Field";

const labels = { needs_review: "Needs manual review", verified: "Verified", denied: "Ineligible" };
const checks = [
  [
    "identity_confirmed",
    "I verified the legal name, business reference, category and control of the selected site or listing.",
  ],
  [
    "authority_confirmed",
    "I verified each current owner's authority to represent this business and accept the merchant agreement.",
  ],
  ["address_authorized", "I verified the postal address and permission to display it."],
  ["mailboxes_confirmed", "I verified control of both mailboxes."],
] as const;

export function BusinessVerification({
  location,
  operatorView,
}: {
  location: Location;
  operatorView: boolean;
}) {
  const queryKey = [...reviewRequestsKey(location.id), "business-review", operatorView];
  const client = useQueryClient();
  const review = useQuery({ queryKey, queryFn: () => api.businessReview(location.id) });
  return (
    <section className="card set-card" aria-label="Business verification">
      <h2 className="set-title">Business verification</h2>
      <p role="status">{review.data ? labels[review.data.status] : "Verification unavailable"}</p>
      <p className="set-sub">
        This review concerns automated review requests. Delivery remains disabled. You can still
        share permitted review links.
      </p>
      <ErrorNote error={review.error} />
      {operatorView && review.data?.revision && (
        <DecisionForm
          key={review.data.revision}
          location={location}
          revision={review.data.revision}
          category={review.data.category}
          saved={(value) => client.setQueryData(queryKey, value)}
        />
      )}
    </section>
  );
}

function DecisionForm({
  location,
  revision,
  category,
  saved,
}: {
  location: Location;
  revision: string;
  category: BusinessReview["category"];
  saved: (value: BusinessReview) => void;
}) {
  const [outcome, setOutcome] = useState("hold");
  const [pending, setPending] = useState<BusinessDecision | null>(null);
  const [invalid, setInvalid] = useState(false);
  const save = useMutation({
    mutationFn: (input: BusinessDecision) => api.decideBusiness(location.id, input),
    onSuccess: saved,
    onSettled: () => setPending(null),
  });
  return (
    <form
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const proof =
          outcome === "verify"
            ? Object.fromEntries(checks.map(([name]) => [name, data.has(name)]))
            : {};
        const parsed = BusinessDecisionSchema.safeParse({
          ...Object.fromEntries(data),
          ...proof,
          ...(outcome === "verify" && { all_owners_confirmed: proof.authority_confirmed }),
          revision,
        });
        setInvalid(!parsed.success);
        if (parsed.success) setPending(parsed.data);
      }}
    >
      <p>
        {location.primary_category || "No category supplied"}.{" "}
        {category === "allowed"
          ? "Check independent evidence before verifying. Hold any unclear match or ownership transfer."
          : category === "sensitive"
            ? "Sensitive businesses cannot use automated requests."
            : "Confirm the category and have the business update its details before verifying."}
      </p>
      <Field
        label="Business reference"
        name="business_ref"
        hint="Use the same registry and registration number across accounts. Use letters, numbers and hyphens only."
        required
        minLength={4}
        maxLength={80}
      />
      <label className="field">
        Decision
        <select name="outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
          <option value="hold">Hold for manual review</option>
          <option value="deny">Deny automated requests</option>
          {category === "allowed" && <option value="verify">Verify business</option>}
        </select>
      </label>
      {outcome === "verify" && (
        <>
          <Field label="Legal name" name="legal_name" required minLength={2} maxLength={160} />
          <Field
            label="Authorized postal address"
            name="postal_address"
            required
            minLength={8}
            maxLength={300}
          />
          <Field
            label="Business email"
            name="business_email"
            type="email"
            required
            maxLength={254}
          />
          <Field label="Reply email" name="reply_email" type="email" required maxLength={254} />
          <label className="field">
            Proof of control
            <select name="control" required defaultValue="">
              <option value="">Choose a verified source</option>
              {location.website && <option value="website">Website</option>}
              <option value="listing">Business listing</option>
            </select>
          </label>
          {checks.map(([name, text]) => (
            <label className="check" key={name}>
              <input type="checkbox" required name={name} />
              {text}
            </label>
          ))}
        </>
      )}
      {invalid && <p role="alert">Check the reference, addresses and verification details.</p>}
      <ErrorNote error={save.error} />
      <button type="submit" disabled={save.isPending}>
        Review decision
      </button>
      <Asking
        open={!!pending}
        ask={{
          title:
            outcome === "verify"
              ? "Verify this business?"
              : outcome === "deny"
                ? "Deny automated requests?"
                : "Hold for manual review?",
          confirm: "Record decision",
          body: `${location.name} (${pending?.business_ref}). This decision will be audited. Existing restrictions still apply.`,
        }}
        destructive={outcome === "deny"}
        onClose={() => setPending(null)}
        onConfirm={() => {
          if (pending && !save.isPending) save.mutate(pending);
        }}
      />
    </form>
  );
}
