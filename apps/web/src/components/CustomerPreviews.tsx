import {
  consentWording,
  MERCHANT_SAMPLE_CODE,
  type MerchantSetup,
  REVIEW_CHOICE,
  REVIEW_SENDER,
  reviewInvitation,
  verificationEmail,
} from "@nearcited/shared";

interface PreviewProps {
  setup: MerchantSetup;
  /** The app's own address, which the links in the emails lead to. */
  origin: string;
}

/**
 * What an owner reads and approves before their customers can be asked. Every word a customer sees
 * comes from the shared package, which the consent page and the emails are made from too.
 */
export function CustomerPreviews({ setup, origin }: PreviewProps) {
  const { explained, consent, eligible, privacy, request } = consentWording({
    business: setup.business,
    zone: setup.zone ?? "",
  });
  return (
    <>
      <p>
        Sample screens only. Links and choices are inactive. If this wording changes, we’ll ask you
        to approve it again.
      </p>
      <h4>Consent page</h4>
      <strong>{REVIEW_CHOICE.question}</strong>
      <p>{REVIEW_CHOICE.note}</p>
      <ul>
        <li>{REVIEW_CHOICE.now}</li>
        <li>{REVIEW_CHOICE.later}</li>
      </ul>
      {explained.map((text) => (
        <p key={text}>{text}</p>
      ))}
      <p>{privacy}</p>
      <p>☐ {consent}</p>
      <p>☐ {eligible}</p>
      <p>Email address · {request}</p>
      <VerificationEmail setup={setup} origin={origin} />
      <ReviewEmail setup={setup} origin={origin} />
    </>
  );
}

export function VerificationEmail({ setup, origin }: PreviewProps) {
  return (
    <>
      <h4>Verification email</h4>
      <p className="set-wording">
        {verificationEmail({
          business: setup.business,
          code: MERCHANT_SAMPLE_CODE,
          stop: `${origin}/opt-out/[personal link]`,
          privacy: `${origin}/privacy`,
        })}
      </p>
    </>
  );
}

export function ReviewEmail({ setup, origin }: PreviewProps) {
  const { business, reply_email, postal_address } = setup;
  if (!reply_email || !postal_address || !setup.destination) return null;
  const mail = reviewInvitation(
    { business, reply_email, postal_address },
    {
      review: `${origin}/r/[personal link]`,
      unsubscribe: `${origin}/opt-out/[personal link]`,
      privacy: `${origin}/privacy`,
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
