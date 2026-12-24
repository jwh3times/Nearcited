import {
  MERCHANT_SAMPLE_CODE,
  type MerchantChange,
  type MerchantSetup,
  REVIEW_EMAIL_VERSION,
  REVIEW_SENDER,
  reviewInvitation,
} from "@nearcited/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api";
import { reviewRequestsKey } from "../lib/review-requests";
import { suspended } from "../lib/suspensions";
import { Asking } from "./Dialog";
import { ErrorNote } from "./ErrorNote";
import { Field } from "./Field";
import { useSuspensions } from "./SuspensionNotice";

const steps = {
  contacts: "Reply mailbox and postal address",
  destination: "Google review destination",
  agreement: "Merchant agreement",
  preview: "Customer previews",
  test: "Synthetic test",
  pending: "Activation pending",
};

const renewalKey = (id: string) => [...reviewRequestsKey(id), "merchant-renewal"];

export function RenewalNotice({
  id,
  organizationId,
  onSettings,
}: {
  id: string;
  organizationId: string;
  onSettings?: (() => void) | undefined;
}) {
  const { data } = useQuery({
    queryKey: renewalKey(id),
    queryFn: () => api.merchantRenewal(id),
    refetchInterval: 60_000,
  });
  const suspensions = useSuspensions(id, organizationId);
  // The suspension has its own notice, which says why and how to appeal.
  if (data?.state === "restricted" && suspended(suspensions.data?.suspensions ?? [])) return null;
  if (!data?.notice) return null;
  const due = data.due_at && new Date(data.due_at).toLocaleString();
  const title =
    data.state === "restricted"
      ? "Automated requests are restricted"
      : data.state === "agreement"
        ? "New merchant agreement required"
        : data.state === "expired"
          ? "Annual verification expired"
          : data.state === "review"
            ? "Business details need review"
            : data.state === "setup"
              ? "Finish automated review setup"
              : "Annual verification due soon";
  return (
    <section className="card set-card" aria-label="Review request renewal">
      <h2 className="set-title" role="alert">
        {title}
      </h2>
      {data.state === "restricted" ? (
        <p>Contact support about the restriction. Repeating setup cannot lift it.</p>
      ) : data.state === "agreement" ? (
        <p>Review the updated terms and accept the new version in Settings.</p>
      ) : data.state === "setup" ? (
        <p>
          Resume setup in Settings to complete the remaining contact, agreement and preview checks.
        </p>
      ) : (
        <p>
          Ask for a new review of your business identity, category, reply mailbox and postal
          address. Then confirm the Google link, accept the agreement again and repeat the previews
          and test.
        </p>
      )}
      {due && <p>Renewal deadline · {due}</p>}
      <p className="set-sub">
        Automated delivery remains disabled. Privacy choices are still available.
      </p>
      {onSettings && (
        <button type="button" onClick={onSettings}>
          Open renewal settings
        </button>
      )}
    </section>
  );
}

export function MerchantOnboarding({ id }: { id: string }) {
  const client = useQueryClient();
  const queryKey = [...reviewRequestsKey(id), "merchant-setup"];
  const { data, error } = useQuery({ queryKey, queryFn: () => api.merchantSetup(id) });
  const save = useMutation({
    mutationFn: (change: MerchantChange) => api.advanceMerchant(id, change),
    onSuccess: (value) => {
      client.setQueryData(queryKey, value);
      return client.invalidateQueries({ queryKey: renewalKey(id) });
    },
    onError: () => client.invalidateQueries({ queryKey: reviewRequestsKey(id) }),
  });
  if (!data) return <ErrorNote error={error} />;
  const current = Object.keys(steps).indexOf(data.step);
  return (
    <section className="card set-card" aria-label="Automated review setup">
      <h2 className="set-title">Automated review setup</h2>
      <p className="set-sub">
        Your progress saves after each step. Sending stays off until separate approval.
      </p>
      {data.step === "renew" ? (
        <p>Annual verification is due. Ask for a fresh business review before continuing.</p>
      ) : (
        <>
          <ol>
            {Object.entries(steps).map(([step, label], index) => (
              <li key={step} aria-current={index === current ? "step" : undefined}>
                {index < current ? "Done · " : null}
                {index === current ? <strong>{label}</strong> : label}
              </li>
            ))}
          </ol>
          {data.accepted_at && (
            <p>
              Agreement {data.version} accepted on {new Date(data.accepted_at).toLocaleDateString()}
              .
            </p>
          )}
          <SetupStep
            key={data.review_id + data.version + data.step}
            setup={data}
            submit={save.mutate}
            busy={save.isPending}
          />
          <ErrorNote error={save.error} />
        </>
      )}
    </section>
  );
}

function SetupStep({
  setup,
  submit,
  busy,
}: {
  setup: MerchantSetup;
  submit: (change: MerchantChange) => void;
  busy: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const { step, version, review_id, destination, zone } = setup;
  const base = { version, review_id };
  switch (step) {
    case "contacts":
      return (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            submit({
              ...base,
              step,
              reply_email: String(values.get("reply")),
              postal_address: String(values.get("address")),
            });
          }}
        >
          <p>
            Enter the mailbox and postal address checked during verification. These details will
            appear in your review email.
          </p>
          <Field label="Verified reply email" name="reply" type="email" required maxLength={254} />
          <Field
            label="Postal address for display"
            name="address"
            required
            minLength={8}
            maxLength={300}
          />
          <button type="submit" disabled={busy}>
            Check contact details
          </button>
        </form>
      );
    case "destination":
      return destination && zone ? (
        <>
          <p>
            Check that this Google review link belongs to {setup.business}. You do not need to
            submit a review.
          </p>
          <p className="set-wording">
            Check the address at{" "}
            <a href={destination} target="_blank" rel="noreferrer">
              {destination}
            </a>
            .
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => submit({ ...base, step, url: destination })}
          >
            Confirm Google destination
          </button>
        </>
      ) : (
        <p>
          Add a Google review link in Listings and a time zone in Settings, then request a fresh
          business review.
        </p>
      );
    case "agreement":
      return (
        <>
          <h3>Merchant agreement · {version}</h3>
          <p>
            I have authority to represent {setup.business}. I will offer the same choice to every
            eligible customer after service, obtain permission for one email and honor withdrawals
            immediately. I will never offer incentives, screen for positive sentiment or manipulate
            reviews.
          </p>
          <p>
            I will protect confidential information, exclude sensitive transactions, share only
            permitted data and help customers exercise their privacy rights.
          </p>
          <p>
            Nearcited processes data only on documented instructions, limits access to authorized
            staff and processors, safeguards records and prohibits reuse. Both parties will support
            audits, cooperate on incidents and privacy requests, and delete data when no longer
            needed.
          </p>
          <p>
            Either party can suspend or terminate service. Requests stop on suspension or
            termination. On termination, processors must delete remaining data except records
            required for compliance or withdrawals. Renew annually and after material changes.
          </p>
          <button type="button" disabled={busy} onClick={() => setAsking(true)}>
            Review acceptance
          </button>
          <Asking
            open={asking}
            ask={{
              title: "Accept the merchant agreement?",
              body: `I am authorized to accept version ${version} for ${setup.business}. My acceptance and its date will be recorded.`,
              confirm: "Accept agreement",
            }}
            onClose={() => setAsking(false)}
            onConfirm={() => {
              setAsking(false);
              submit({ ...base, step, accepted: true });
            }}
          />
        </>
      );
    case "preview":
      return (
        <>
          <Previews setup={setup} />
          <button
            type="button"
            disabled={busy}
            onClick={() => submit({ ...base, step, approved: true, wording: REVIEW_EMAIL_VERSION })}
          >
            Approve previews
          </button>
        </>
      );
    case "test":
      return (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit({ ...base, step, code: String(new FormData(event.currentTarget).get("code")) });
          }}
        >
          <p>
            Simulated inbox for customer@example.com. Enter the code from this sample email to check
            the review message. No email will be sent.
          </p>
          <VerificationEmail />
          <Field
            label="Sample code"
            name="code"
            required
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
          />
          <button type="submit" disabled={busy}>
            Run synthetic test
          </button>
        </form>
      );
    case "pending":
      return (
        <>
          <p role="status">
            Synthetic test completed {new Date(setup.tested_at ?? "").toLocaleString()}. Nothing was
            sent. Operator approval is still required.
          </p>
          <details className="set-more">
            <summary>View the simulated inbox</summary>
            <ReviewEmail setup={setup} />
          </details>
        </>
      );
    case "renew":
      return null;
  }
}

function VerificationEmail() {
  return (
    <>
      <h4>Verification email</h4>
      <p>
        Enter {MERCHANT_SAMPLE_CODE} to verify your email address. The code expires in ten minutes.
        If you did not request it, ignore this message.
      </p>
    </>
  );
}

function ReviewEmail({ setup }: { setup: MerchantSetup }) {
  const { business, reply_email, postal_address } = setup;
  if (!reply_email || !postal_address || !setup.destination) return null;
  const mail = reviewInvitation(
    { business, reply_email, postal_address },
    {
      review: `${window.location.origin}/r/[personal link]`,
      unsubscribe: `${window.location.origin}/opt-out/[personal link]`,
      privacy: `${window.location.origin}/privacy`,
    },
  );
  return (
    <>
      <h4>Review email</h4>
      <p>
        Sample links are inactive. Customers can skip the optional question and go straight to{" "}
        {setup.destination}.
      </p>
      <p className="set-wording">
        From {mail.from_name} &lt;{REVIEW_SENDER}&gt; · Reply to {mail.reply_to}
      </p>
      <strong>{mail.subject}</strong>
      <p className="set-wording">{mail.text}</p>
    </>
  );
}

function Previews({ setup }: { setup: MerchantSetup }) {
  return (
    <>
      <p>Sample screens only. Links and choices are inactive.</p>
      <h4>Consent page</h4>
      <strong>Would you like to leave a review?</strong>
      <p>
        Your feedback is optional. We welcome honest reviews, positive or negative. Your choice will
        not affect your purchase or service.
      </p>
      <p>
        {setup.business} · Google · {setup.zone}
      </p>
      <ul>
        <li>Leave a review now</li>
        <li>Email me a review link tomorrow</li>
      </ul>
      <p>
        ☐ I agree to receive one review request from {setup.business} through Nearcited tomorrow
        morning at 10 a.m. local time. I can cancel before it is sent.
      </p>
      <p>☐ I am at least 18 years old and live in North Carolina.</p>
      <p>We will email you a verification code first.</p>
      <p>Privacy</p>
      <p>
        Nearcited processes your email address on behalf of {setup.business} to verify your address
        and send the review request you choose. We delete your readable address within 24 hours
        after our email provider accepts the review request for sending. We retain limited records
        of your permission and communication preferences. You can cancel or manage your privacy
        choices at any time.
      </p>
      <p>Email address · Request a code</p>
      <VerificationEmail />
      <ReviewEmail setup={setup} />
    </>
  );
}
