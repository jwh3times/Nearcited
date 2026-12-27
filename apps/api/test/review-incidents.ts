import {
  CRITICAL_INCIDENTS,
  type PrivacyAttention,
  type ReviewAlert,
  type ReviewIncident,
  type ReviewIncidentStep,
  type ReviewIncidentStepped,
  type ReviewMonitor,
  type ReviewNotices,
} from "@nearcited/shared";
import type { MemoryDb } from "./memory-store";

/**
 * Mirrors the functions of `20261227000000_review_incidents.sql` for the in-memory store. The rules
 * themselves, and what counts as a fault or deserves a look, are tested against the database in
 * `packages/db/test/review-incidents.test.ts`. A test here puts its own in `reviewAdvisories`.
 */

type Kind = ReviewIncident["kind"];
/** A row of `review_incidents`. */
export interface ReviewIncidentRow extends Omit<ReviewIncident, "organization" | "references"> {
  organization_id: string | null;
  location_id: string | null;
  evidence: string[];
}
interface Place {
  kind: Kind;
  organization_id?: string | null;
  location_id?: string | null;
  evidence?: string[];
  /** The operator said so, which is more of it even without a reference. */
  reported?: boolean;
}
interface Rules {
  now: () => string;
  /** Suspends the whole service, or finds what already does, and ends what waits. */
  suspend: () => string;
  suspended: (locationId: string) => boolean;
  /** Whether someone who chose this mailbox has said stop. */
  stopped: (choice: { org: string; business: string; fingerprint: string }) => boolean;
  privacy: () => PrivacyAttention;
}

const critical = (kind: Kind) => CRITICAL_INCIDENTS.some((known) => known === kind);
const MINUTE = 60_000;

export function reviewIncidents(db: MemoryDb, rules: Rules) {
  const { now } = rules;
  const ago = (at: string) => Date.parse(now()) - Date.parse(at);
  const waiting = () =>
    db.reviewLinks.flatMap((link) => {
      const action = db.actions.find((a) => a.id === link.actionId);
      return action && (action.status === "proposed" || action.status === "approved")
        ? [{ link, action }]
        : [];
    });
  const view = (i: ReviewIncidentRow): ReviewIncident => {
    const { organization_id, location_id, evidence, location: _name, ...kept } = i;
    return {
      ...kept,
      organization: db.organizations.find((o) => o.id === organization_id)?.name ?? null,
      location: db.locations.find((l) => l.id === location_id)?.name ?? null,
      references: evidence.length,
    };
  };

  const open = ({
    kind,
    organization_id = null,
    location_id = null,
    evidence = [],
    reported = false,
  }: Place): ReviewIncidentRow => {
    let i = db.reviewIncidents.find(
      (kept) =>
        kept.kind === kind &&
        !kept.closed_at &&
        kept.organization_id === organization_id &&
        kept.location_id === location_id,
    );
    if (!i) {
      i = {
        id: crypto.randomUUID(),
        kind,
        severity: critical(kind) ? "critical" : "high",
        scope: location_id ? "location" : organization_id ? "organization" : "service",
        organization_id,
        location_id,
        location: null,
        evidence,
        suspension_id: null,
        opened_at: now(),
        alerted_at: null,
        contained_at: now(),
        owner_at: null,
        counsel_at: null,
        assessed_at: null,
        notify: null,
        notified_at: null,
        fixed_at: null,
        retested_at: null,
        closed_at: null,
      };
      db.reviewIncidents.push(i);
    } else {
      const kept = i.evidence;
      const added = evidence.filter((id) => !kept.includes(id));
      if (added.length > 0 || reported)
        Object.assign(i, {
          evidence: [...kept, ...added],
          assessed_at: null,
          notify: null,
          notified_at: null,
          fixed_at: null,
          retested_at: null,
          alerted_at: null,
        });
    }
    if (critical(kind)) i.suspension_id = rules.suspend();
    return i;
  };

  const faults = (reports: boolean): Place[] => {
    const found: Place[] = [];
    const service = (kind: Kind, evidence: string[]) =>
      evidence.length > 0 && found.push({ kind, evidence });
    service(
      "suppression",
      waiting().flatMap(({ link, action }) => {
        const choice = db.reviewChoices.get(link.reservation?.receipt ?? "");
        return choice && (choice.cancelled || rules.stopped(choice)) ? [action.id] : [];
      }),
    );
    service(
      "breach",
      db.privacyRequests.flatMap((r) =>
        r.case?.breach_at && !r.case.breach_assessed_at ? [r.id] : [],
      ),
    );
    if ([...db.reviewAddresses.values()].some((a) => ago(a.delete_at) >= 10 * MINUTE))
      found.push({ kind: "overdue_deletion" });
    if (
      !reports &&
      (waiting().length > 0 ||
        db.reviewLinks.some((r) => r.handoff && ago(r.handoff.at) < 24 * 60 * MINUTE))
    )
      found.push({ kind: "complaints" });
    return found;
  };

  const monitor = (): ReviewMonitor => {
    const links = db.reviewLinks.map((link) => ({
      link,
      action: db.actions.find((a) => a.id === link.actionId),
    }));
    const count = (is: (item: (typeof links)[number]) => boolean) => links.filter(is).length;
    const places = db.locations.filter((l) => db.businessReviews.get(l.id)?.status === "verified");
    const suspended = places.filter((l) => rules.suspended(l.id));
    const held = places.filter((l) => !suspended.includes(l) && paused(l.id));
    const reasons = db.reviewLinks.flatMap(
      ({ handoff }) =>
        db.stoppedAddresses.find((s) => handoff && s.fingerprint === handoff.fingerprint)?.reason ??
        [],
    );
    const privacy = rules.privacy();
    const cases = db.privacyRequests.flatMap((r) => (r.case && !r.case.closed_at ? [r.case] : []));
    return {
      businesses: {
        active: places.length - suspended.length - held.length,
        paused: held.length,
        suspended: suspended.length,
      },
      requests: {
        invitations: links.length,
        code_requests: db.reviewChoices.size,
        verified: count(({ link }) => link.reservation !== undefined),
        abandoned: count(
          ({ link }) =>
            !link.reservation &&
            [...db.reviewChoices].some(
              ([receipt, choice]) =>
                choice.token === link.token && !db.reviewAddresses.has(receipt),
            ),
        ),
        retries: links.reduce(
          (sum, { action }) => sum + Math.max((action?.attempts ?? 0) - 1, 0),
          0,
        ),
        handed_over: count(({ action }) => Boolean(action?.review_delivery)),
        delivered: count(({ action }) =>
          ["delivered", "late"].includes(action?.review_delivery ?? ""),
        ),
        unresolved: count(({ action }) =>
          ["accepted", "unknown", "expired"].includes(action?.review_delivery ?? ""),
        ),
        failed: count(
          ({ action }) =>
            action?.review_delivery === "failed" ||
            (action?.status === "failed" && !action.review_delivery),
        ),
        expired: count(({ action }) => action?.lapse_reason === "expired"),
        cancelled: count(
          ({ link, action }) => link.reservation?.released === "cancel" && !action?.review_delivery,
        ),
        excluded: count(({ action }) => action?.status === "declined"),
        duplicates_prevented: count(({ link }) => link.duplicate === true),
      },
      rates: {
        sent: count(({ link }) => link.handoff !== undefined),
        bounces: reasons.filter((reason) => reason === "bounce").length,
        complaints: reasons.filter((reason) => reason === "complaint").length,
      },
      failed_stops: [...db.marketingStops.values()].filter((s) => s.state === "failed").length,
      overdue_deletions: [...db.reviewAddresses.values()].filter((a) => ago(a.delete_at) >= 0)
        .length,
      privacy: {
        ...privacy,
        open: cases.length,
        next_due_at: cases.map((c) => c.due_at).sort()[0] ?? null,
      },
      incidents: db.reviewIncidents.map(view),
      advisories: [...db.reviewAdvisories],
      ended: db.reviewSuspensions.filter((s) => s.final && !s.lifted_at).map((s) => s.id),
      quarter: null,
    };
  };

  const paused = (locationId: string) =>
    db.reviewIncidents.some(
      (i) =>
        !i.closed_at &&
        i.severity === "high" &&
        (i.scope === "service" ||
          (i.scope === "location" && i.location_id === locationId) ||
          (i.scope === "organization" &&
            i.organization_id === db.locations.find((l) => l.id === locationId)?.organization_id)),
    );

  return {
    open,
    paused,
    monitor,
    watch(reports: boolean): ReviewAlert[] {
      for (const fault of faults(reports)) open(fault);
      return db.reviewIncidents
        .filter((i) => !i.alerted_at && !i.closed_at)
        .map(({ id, kind, severity, scope }) => ({ id, kind, severity, scope }));
    },
    told(ids: string[]) {
      for (const i of db.reviewIncidents)
        if (ids.includes(i.id) && !i.alerted_at) i.alerted_at = now();
    },
    notices: (locationId: string): ReviewNotices => ({
      paused: paused(locationId),
      ended: db.reviewSuspensions.some(
        (s) => s.final && !s.lifted_at && rules.suspended(locationId),
      ),
      watch: (["rates", "volume"] as const).filter((kind) =>
        db.reviewAdvisories.some(
          (a) => a.kind === kind && (a.location_id ?? locationId) === locationId,
        ),
      ),
    }),

    step(change: ReviewIncidentStep): ReviewIncidentStepped | null {
      const answer = (
        i: ReviewIncidentRow,
        refused: ReviewIncidentStepped["refused"] = null,
      ): ReviewIncidentStepped => ({ incident: view(i), references: null, refused });
      if (change.step === "quarter")
        return { incident: null, references: null, refused: "reviewed" };
      if (change.step === "report") {
        const at = db.locations.find((l) => l.id === change.location_id);
        if (change.location_id && !at) return null;
        const { reference } = change;
        if (
          reference &&
          !db.actions.some((a) => a.id === reference) &&
          !db.privacyRequests.some((r) => r.id === reference)
        )
          return { incident: null, references: null, refused: "no_reference" };
        return answer(
          open({
            kind: change.kind,
            evidence: reference ? [reference] : [],
            reported: true,
            ...(at &&
              !critical(change.kind) && {
                organization_id: at.organization_id,
                location_id: at.id,
              }),
          }),
        );
      }
      const i = db.reviewIncidents.find((kept) => kept.id === change.id);
      if (!i) return null;
      if (change.step === "look") return { ...answer(i), references: i.evidence };
      if (i.closed_at) return answer(i, "closed");
      if (change.step === "owner") i.owner_at = now();
      else if (change.step === "counsel") i.counsel_at = now();
      else if (change.step === "assess") {
        if (!i.counsel_at) return answer(i, "no_counsel");
        Object.assign(i, { assessed_at: now(), notify: change.notify, notified_at: null });
      } else if (change.step === "notified") {
        if (i.notify !== "required") return answer(i, "nobody_to_notify");
        i.notified_at = now();
      } else if (change.step === "fixed") Object.assign(i, { fixed_at: now(), retested_at: null });
      else if (change.step === "retested") {
        if (!i.fixed_at) return answer(i, "not_fixed");
        i.retested_at = now();
      } else {
        const grave = i.severity === "critical" || i.kind === "sensitive_intake";
        if (grave && !(i.owner_at && i.counsel_at)) return answer(i, "not_escalated");
        if (grave && !i.assessed_at) return answer(i, "not_assessed");
        if (i.notify === "required" && !i.notified_at) return answer(i, "not_notified");
        if (!i.fixed_at) return answer(i, "not_fixed");
        if (!i.retested_at) return answer(i, "not_retested");
        if (faults(true).some((fault) => fault.kind === i.kind)) return answer(i, "still_wrong");
        i.closed_at = now();
      }
      return answer(i);
    },
  };
}
