import { MerchantAgreementDraft } from "../../components/MerchantAgreement";
import { PRIVACY_DRAFT } from "./privacy-versions";

/** Wording waiting for counsel, for the operator to read and to send for review. */
export function LegalDrafts() {
  return (
    <main className="prose">
      <h1>Legal drafts</h1>
      <p className="lede">
        Not approved and not in effect. Only the operator can open this page. Customers and owners
        go on seeing the published wording until counsel approves this and a release publishes it.
      </p>
      <section aria-labelledby="draft-privacy">
        <h1 id="draft-privacy">Privacy policy</h1>
        <p>{PRIVACY_DRAFT.summary}</p>
        <PRIVACY_DRAFT.Body />
      </section>
      <section aria-labelledby="draft-agreement">
        <h1 id="draft-agreement">Merchant agreement</h1>
        <MerchantAgreementDraft business="[business]" />
      </section>
    </main>
  );
}
