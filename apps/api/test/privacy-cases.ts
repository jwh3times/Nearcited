import type {
  PRIVACY_KEPT,
  PrivacyAnswer,
  PrivacyAttention,
  PrivacyCase,
  PrivacyHeld,
  PrivacyHelp,
  PrivacyStep,
  PrivacyStepped,
} from "@nearcited/shared";
import type { MemoryDb } from "./memory-store";
import { atLocalTime, sameTimeAfter } from "./zoned-time";

/**
 * Mirrors the functions of `20261223010000_privacy_cases.sql` for the in-memory store. The rules
 * themselves are tested against the database in `packages/db/test/privacy-cases.test.ts`.
 */

const ZONE = "America/New_York";
type Kind = PrivacyCase["kind"];

/** A row of `privacy_cases`, with its `privacy_case_help` rows. */
export interface PrivacyCaseRow
  extends Omit<
    PrivacyCase,
    "id" | "business" | "kind" | "subject" | "received_at" | "overdue" | "help" | "declared"
  > {
  receipts: string[];
  invitations: string[];
  round_at: string;
  help: PrivacyCase["help"];
}

function dueAt(kind: Kind, started: string, complex: boolean, legal: string | null): string {
  const target = sameTimeAfter(started, complex ? 30 : kind === "deletion" ? 7 : 14, false, ZONE);
  if (!legal) return target;
  const next = new Date(Date.parse(`${legal}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const end = atLocalTime(next, "00:00", ZONE);
  return new Date(Math.min(Date.parse(end), Date.parse(target))).toISOString();
}

export function openPrivacyCase(kind: Kind, at: string, receipts: string[]): PrivacyCaseRow {
  return {
    receipts,
    invitations: [],
    round_at: at,
    ack_due_at: sameTimeAfter(at, 2, true, ZONE),
    acknowledged_at: null,
    jurisdiction: null,
    complex: false,
    legal_due_on: null,
    due_at: dueAt(kind, at, false, null),
    looked_at: null,
    carried_out_at: null,
    help: [],
    breach_at: null,
    breach_assessed_at: null,
    closed_at: null,
    outcome: null,
    reason: null,
    kept: [],
    appealed_at: null,
  };
}

const appealUntil = (closed: string | null) =>
  closed && new Date(Date.parse(closed) + 60 * 86400000).toISOString();
type Timed = Pick<
  PrivacyCase,
  "breach_at" | "breach_assessed_at" | "acknowledged_at" | "ack_due_at" | "due_at"
>;
const breached = (c: Timed) => !!c.breach_at && !c.breach_assessed_at;
const nextDue = (c: Timed) =>
  !c.acknowledged_at && c.ack_due_at < c.due_at ? c.ack_due_at : c.due_at;

type Row = MemoryDb["privacyRequests"][number];
interface Context {
  now: () => string;
  /** Withdraws one receipt's request, as withdraw_review() does. */
  withdraw: (receipt: string) => void;
  stopped: (row: Row) => boolean;
}

export function privacyCases(db: MemoryDb, { now, withdraw, stopped }: Context) {
  const find = (id: string) => {
    const row = db.privacyRequests.find((r) => r.id === id && r.expires_at > now());
    return row?.case && row.kind !== "resubscribe" ? { row, kind: row.kind, item: row.case } : null;
  };
  /** The verified locations of the business a request names. */
  const shops = (business: string) =>
    db.locations.filter((l) => {
      const review = db.businessReviews.get(l.id);
      return review?.businessKey === business && review.status === "verified";
    });
  const linkOf = (receipt: string) => {
    const token = db.reviewChoices.get(receipt)?.token;
    return db.reviewLinks.find((l) => l.token === token);
  };
  const unsent = (item: PrivacyCaseRow) =>
    item.receipts.filter((receipt) => {
      const link = linkOf(receipt);
      return (
        db.reviewChoices.get(receipt)?.cancelled === false &&
        link &&
        !link.reservation?.released &&
        !link.handoff
      );
    });
  const evidence = (item: PrivacyCaseRow) =>
    item.invitations.flatMap((token) => db.reviewConsents.get(token) ?? []);
  /** Finds the consents a case is about and keeps them with it. */
  const trace = (row: Row) => {
    const item = row.case;
    if (!item) return;
    const verified = item.receipts.flatMap((receipt) => {
      const link = linkOf(receipt);
      return link?.reservation?.receipt === receipt ? [link.token] : [];
    });
    const sent = db.reviewLinks.flatMap(({ token, handoff }) => {
      const at = db.reviewConsents.get(token)?.record.consent_at;
      return !row.about &&
        handoff?.business === row.business &&
        handoff.fingerprint === row.fingerprint &&
        at &&
        at <= row.received_at
        ? [token]
        : [];
    });
    item.invitations = [...new Set([...item.invitations, ...verified, ...sent])];
  };
  const held = (row: Row, item: PrivacyCaseRow): PrivacyHeld => ({
    unsent: unsent(item).length,
    addresses: item.receipts.filter((r) => db.reviewAddresses.has(r)).length,
    links: item.receipts.filter((r) => db.reviewChoices.has(r)).length,
    consents: evidence(item).length,
    repeat: db.reviewLinks.some((l) => l.handoff && item.invitations.includes(l.token)),
    opted_out: stopped(row),
    marketing: db.marketingStops.has(`${row.business}:${row.fingerprint}`),
  });
  const nothing = (h: PrivacyHeld) => Object.values(h).every((value) => !value);

  const view = (id: string): PrivacyCase | null => {
    const found = find(id);
    if (!found) return null;
    const { row, kind, item } = found;
    const { receipts: _r, invitations: _i, round_at: _a, ...shown } = item;
    return {
      id,
      business: shops(row.business)[0]?.name ?? null,
      kind,
      subject: row.subject,
      received_at: row.received_at,
      overdue: !item.closed_at && nextDue(item) <= now(),
      declared: evidence(item).some(({ record }) => record.nc_resident) ? "US-NC" : null,
      ...shown,
      help: [...item.help].sort((a, b) => a.party.localeCompare(b.party)),
    };
  };

  /** Applies one step, or says why it does not fit. */
  function apply(row: Row, kind: Kind, item: PrivacyCaseRow, change: PrivacyStep) {
    const result: Pick<PrivacyStepped, "held" | "refused"> = { held: null, refused: null };
    const refuse = (refused: PrivacyStepped["refused"]) => ({ ...result, refused });
    if (change.step === "breach") {
      if (breached(item)) return refuse("breach_open");
      Object.assign(item, { breach_at: now(), breach_assessed_at: null });
      return result;
    }
    if (change.step === "assess") {
      if (!breached(item)) return refuse("no_breach");
      item.breach_assessed_at = now();
      return result;
    }
    if (item.closed_at) return refuse("closed");
    if (change.step === "acknowledge") {
      if (item.acknowledged_at) return refuse("acknowledged");
      const { jurisdiction, legal_due_on } = change;
      const due_at = dueAt(kind, item.round_at, item.complex, legal_due_on);
      Object.assign(item, { acknowledged_at: now(), jurisdiction, legal_due_on, due_at });
      return result;
    }
    if (!item.acknowledged_at) return refuse("not_acknowledged");
    if (change.step === "deadline") {
      const { complex, legal_due_on } = change;
      const due_at = dueAt(kind, item.round_at, complex, legal_due_on);
      if (item.due_at <= now() && due_at > item.due_at) return refuse("too_late");
      Object.assign(item, { complex, legal_due_on, due_at });
      return result;
    }
    if (change.step === "ask") {
      if (change.party === "merchant" && !shops(row.business).length) return refuse("no_owner");
      item.help = item.help.filter(({ party }) => party !== change.party);
      item.help.push({ party: change.party, asked_at: now(), confirmed_at: null });
      return result;
    }
    if (change.step === "confirm") {
      const asked = item.help.find((h) => h.party === change.party && !h.confirmed_at);
      if (!asked) return refuse("not_asked");
      asked.confirmed_at = now();
      return result;
    }
    if (change.step === "look") {
      trace(row);
      item.looked_at = now();
      return { ...result, held: held(row, item) };
    }
    if (!item.looked_at) return refuse("not_looked");
    if (change.step === "carry_out") {
      if (kind === "access") return refuse("nothing_to_do");
      trace(row);
      for (const receipt of unsent(item)) withdraw(receipt);
      for (const receipt of item.receipts) db.reviewAddresses.delete(receipt);
      if (kind === "correction" && row.subject)
        for (const { record } of evidence(item))
          record.corrections = [...new Set([...(record.corrections ?? []), row.subject])];
      item.carried_out_at = now();
      return { ...result, held: held(row, item) };
    }
    if (change.step !== "close") throw new Error("invalid step");
    if (change.reason === "accurate" && kind !== "correction") throw new Error("invalid outcome");
    trace(row);
    const left = held(row, item);
    const why = ((): PrivacyStepped["refused"] => {
      if (breached(item)) return "breach_open";
      if (item.help.some((h) => !h.confirmed_at)) return "waiting_on_help";
      const none = kind === "correction" ? !left.consents : nothing(left);
      if (change.reason === "nothing_held") return none ? null : "still_held";
      if (kind === "correction" && none) return "nothing_held";
      if (change.outcome !== "done" || kind === "access") return null;
      if (!item.carried_out_at) return "not_carried_out";
      const { subject } = row;
      const uncorrected =
        subject && evidence(item).some((e) => !e.record.corrections?.includes(subject));
      return left.unsent || left.addresses || uncorrected ? "still_held" : null;
    })();
    if (why) return { held: left, refused: why };
    const kept: Record<(typeof PRIVACY_KEPT)[number], unknown> = {
      address: left.addresses,
      evidence: left.consents,
      repeat: left.repeat,
      stop: left.opted_out,
      links: left.links,
      marketing: left.marketing,
    };
    Object.assign(item, {
      closed_at: now(),
      outcome: change.outcome,
      reason: change.reason,
      kept:
        kind !== "correction" && change.outcome === "done"
          ? Object.entries(kept).flatMap(([name, there]) => (there ? [name] : []))
          : [],
    });
    return { held: left, refused: null };
  }

  return {
    trace,
    /** Whether an open request already asks for this, so that filing it again adds nothing. */
    asked(row: Row, about: string | undefined, receipts: string[]) {
      const { case: item } = row;
      if (!item || item.closed_at || row.about !== about) return false;
      return !!about || receipts.every((receipt) => item.receipts.includes(receipt));
    },
    step(id: string, change: PrivacyStep): PrivacyStepped | null {
      const found = find(id);
      if (!found) return null;
      const result = apply(found.row, found.kind, found.item, change);
      const item = view(id);
      return item && { case: item, ...result };
    },
    list(): PrivacyCase[] {
      const rank = (c: PrivacyCase) => [c.closed_at ? 1 : 0, breached(c) ? 0 : 1, nextDue(c)];
      return db.privacyRequests
        .flatMap(({ id }) => view(id) ?? [])
        .filter((c) => !c.closed_at || now() < (appealUntil(c.closed_at) ?? "") || breached(c))
        .sort((a, b) => (rank(a).join("|") < rank(b).join("|") ? -1 : 1));
    },
    help(organizationId: string): PrivacyHelp {
      return db.privacyRequests.flatMap(({ id }) => {
        const found = find(id);
        const asked = found?.item.help.find((h) => h.party === "merchant" && !h.confirmed_at);
        if (!found || !asked || found.item.closed_at) return [];
        const { row, kind, item } = found;
        const mine = shops(row.business).filter((l) => l.organization_id === organizationId);
        if (!mine.length) return [];
        const days = item.invitations.flatMap((token) => {
          const link = db.reviewLinks.find((l) => l.token === token);
          const ours = db.locations.some(
            (l) => l.id === link?.locationId && l.organization_id === organizationId,
          );
          return ours && link?.day ? [link.day] : [];
        });
        return [
          {
            id,
            business: mine[0]?.name ?? null,
            kind,
            subject: row.subject,
            days: row.subject === "visit" ? [...new Set(days)].sort() : [],
            asked_at: asked.asked_at,
            due_at: item.due_at,
          },
        ];
      });
    },
    answer(row: Row): PrivacyAnswer | null {
      const item = row.case;
      if (!item) return null;
      const until = appealUntil(item.closed_at);
      const open = until !== null && now() < until;
      const released = row.kind === "access" && item.outcome === "done" && open;
      return {
        state: item.closed_at ? "closed" : item.acknowledged_at ? "acknowledged" : "received",
        ack_due_at: item.ack_due_at,
        due_at: item.due_at,
        closed_at: item.closed_at,
        outcome: item.outcome,
        reason: item.reason,
        kept: item.kept,
        appealed_at: item.appealed_at,
        appeal_until: open && !item.appealed_at ? until : null,
        consents_until: released ? until : null,
        consents: released
          ? evidence(item).map(({ record }) => ({
              consent_at: record.consent_at,
              verified_at: record.verified_at,
              consent_version: record.consent_version,
              adult: record.adult,
              nc_resident: record.nc_resident,
              withdrawn_at: record.withdrawn_at,
              outcome: record.outcome,
              corrections: record.corrections ?? [],
              expires_at: record.expires_at,
              location: shops(row.business).find((l) => l.id === record.location_id)?.name ?? null,
              transaction_id: record.transaction_id,
              sent_at:
                db.reviewLinks.find((l) => l.token === record.invitation)?.handoff?.at ?? null,
            }))
          : null,
      };
    },
    appeal(row: Row) {
      const { kind, case: item } = row;
      const until = appealUntil(item?.closed_at ?? null);
      if (!item || kind === "resubscribe" || item.appealed_at || !until || now() >= until) return;
      Object.assign(item, openPrivacyCase(kind, now(), item.receipts), {
        invitations: item.invitations,
        help: item.help,
        breach_at: item.breach_at,
        breach_assessed_at: item.breach_assessed_at,
        complex: true,
        due_at: dueAt(kind, now(), true, null),
        appealed_at: now(),
      });
    },
    attention(): PrivacyAttention {
      const items = db.privacyRequests.flatMap((r) => r.case ?? []);
      const open = items.filter((c) => !c.closed_at);
      return {
        breaches: items.filter(breached).length,
        unacknowledged: open.filter((c) => !c.acknowledged_at && c.ack_due_at <= now()).length,
        overdue: open.filter((c) => c.due_at <= now()).length,
      };
    },
    /** What drop_spent_contacts() does to the cases. */
    forget() {
      for (const { case: item } of db.privacyRequests) {
        const until = appealUntil(item?.closed_at ?? null);
        if (item && until && until <= now() && !breached(item))
          Object.assign(item, { receipts: [], invitations: [] });
      }
    },
  };
}
