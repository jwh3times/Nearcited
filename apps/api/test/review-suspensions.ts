import type {
  OwnReviewSuspension,
  ReviewAppealed,
  ReviewSuspension,
  ReviewSuspensionStep,
  ReviewSuspensionStepped,
} from "@nearcited/shared";
import type { MemoryDb } from "./memory-store";
import { sameTimeAfter } from "./zoned-time";

/**
 * Mirrors the functions of `20261224010000_review_suspensions.sql` for the in-memory store. The
 * rules themselves are tested against the database in
 * `packages/db/test/review-suspensions.test.ts`.
 */

/** A row of `review_suspensions`, with its `review_appeals` rows, the latest first. */
export interface ReviewSuspensionRow
  extends Omit<ReviewSuspension, "organization" | "location" | "appeals"> {
  appeals: Omit<ReviewSuspension["appeals"][number], "overdue">[];
  /** The locations there already were, which the database tells by when each was made. */
  existing: string[];
  /** Those of them already verified as the same business. */
  branches: string[];
  business_keys: string[];
  /** A breach of the terms made again after one was confirmed. */
  final: boolean;
}

interface Rules {
  now: () => string;
  /** What `end_suspended_reviews()` does to the locations a new suspension reaches. */
  end: (at: (locationId: string) => boolean) => void;
}

/** The reasons that are a breach of the terms. */
const TERMS: string[] = ["consent", "manipulation", "abuse"];
const THIRTY_DAYS = 30 * 86_400_000;
const time = (at: string | null) => (at === null ? Number.POSITIVE_INFINITY : Date.parse(at));

export function reviewSuspensions(db: MemoryDb, { now, end }: Rules) {
  /** The verified businesses at one location, or at all of an organization's. */
  const verifiedAt = (organizationId: string | null, locationId: string | null) =>
    db.locations.flatMap((l) => {
      const review = db.businessReviews.get(l.id);
      return l.organization_id === organizationId &&
        (locationId === null || l.id === locationId) &&
        review?.status === "verified"
        ? [review.businessKey]
        : [];
    });
  const covers = (s: ReviewSuspensionRow, locationId: string) => {
    const location = db.locations.find((l) => l.id === locationId);
    if (!location) return false;
    if (s.scope === "service") return true;
    const review = db.businessReviews.get(locationId);
    const key = review?.businessKey;
    const sameBusiness =
      key !== undefined &&
      (s.business_keys.includes(key) || verifiedAt(s.organization_id, s.location_id).includes(key));
    const own = location.organization_id === s.organization_id;
    if (s.scope === "organization") return own || sameBusiness;
    return (
      locationId === s.location_id ||
      (sameBusiness && !s.branches.includes(locationId)) ||
      (s.location_id === null &&
        own &&
        !s.existing.includes(locationId) &&
        (s.business_keys.length === 0 || review?.status !== "verified"))
    );
  };
  const suspended = (locationId: string, issued?: string) =>
    db.reviewSuspensions.some(
      (s) =>
        (s.lifted_at === null || (issued !== undefined && time(s.lifted_at) >= time(issued))) &&
        covers(s, locationId),
    );
  const recent = (s: ReviewSuspensionRow) => time(s.lifted_at) > Date.parse(now()) - THIRTY_DAYS;
  const open = (s: ReviewSuspensionRow) => s.appeals.find((a) => a.decided_at === null);
  const appealsOf = (s: Pick<ReviewSuspensionRow, "appeals">) =>
    s.appeals.map((a) => ({
      ...a,
      overdue: a.decided_at === null && time(a.due_at) <= Date.parse(now()),
    }));
  const view = ({
    existing: _existing,
    branches: _branches,
    business_keys: _keys,
    final: _final,
    ...s
  }: ReviewSuspensionRow): ReviewSuspension => ({
    ...s,
    organization: db.organizations.find((o) => o.id === s.organization_id)?.name ?? null,
    location: db.locations.find((l) => l.id === s.location_id)?.name ?? null,
    appeals: appealsOf(s),
  });
  /** In force before lifted, and the latest first. */
  const latest = (a: ReviewSuspensionRow, b: ReviewSuspensionRow) =>
    Number(a.lifted_at !== null) - Number(b.lifted_at !== null) ||
    (b.lifted_at ?? b.suspended_at).localeCompare(a.lifted_at ?? a.suspended_at);

  return {
    suspended,

    /** An organization's own, as `export_organization()` lists them. */
    exported: (organizationId: string) =>
      db.reviewSuspensions
        .filter((s) => s.organization_id === organizationId)
        .map((s) => {
          const { organization_id: _org, organization: _name, location: _at, ...kept } = view(s);
          return kept;
        }),

    list(locationId?: string): ReviewSuspension[] {
      const due = (s: ReviewSuspensionRow) => time(open(s)?.due_at ?? null);
      return db.reviewSuspensions
        .filter((s) =>
          locationId === undefined ? recent(s) : s.lifted_at === null && covers(s, locationId),
        )
        .sort((a, b) => (due(a) === due(b) ? latest(a, b) : due(a) - due(b)))
        .map(view);
    },

    step(change: ReviewSuspensionStep): ReviewSuspensionStepped | null {
      if (change.step === "suspend") {
        const location =
          change.scope === "location"
            ? db.locations.find((l) => l.id === change.location_id)
            : undefined;
        if (change.scope === "location" && !location) return null;
        const organization_id =
          change.scope === "organization"
            ? change.organization_id
            : (location?.organization_id ?? null);
        if (organization_id && !db.organizations.some((o) => o.id === organization_id)) return null;
        const keys = verifiedAt(organization_id, location?.id ?? null);
        const active = db.reviewSuspensions.find(
          (s) =>
            s.lifted_at === null &&
            s.scope === change.scope &&
            s.organization_id === organization_id &&
            s.location_id === (location?.id ?? null),
        );
        if (active) return { suspension: view(active), refused: "suspended" };
        const made: ReviewSuspensionRow = {
          id: crypto.randomUUID(),
          scope: change.scope,
          organization_id,
          location_id: location?.id ?? null,
          reason: change.reason,
          suspended_at: now(),
          lifted_at: null,
          lift_reason: null,
          appeals: [],
          existing: db.locations.map((l) => l.id),
          business_keys: keys,
          final:
            TERMS.includes(change.reason) &&
            db.reviewSuspensions.some(
              (s) =>
                TERMS.includes(s.reason) &&
                (s.lifted_at
                  ? s.lift_reason !== "in_error"
                  : s.appeals.some((appeal) => appeal.outcome === "rejected")) &&
                (s.organization_id === organization_id ||
                  s.business_keys.some((key) => keys.includes(key))),
            ),
          branches: db.locations
            .filter((l) => {
              const review = db.businessReviews.get(l.id);
              return (
                location !== undefined &&
                l.organization_id === organization_id &&
                l.id !== location.id &&
                review?.status === "verified" &&
                keys.includes(review.businessKey)
              );
            })
            .map((l) => l.id),
        };
        db.reviewSuspensions.push(made);
        end((locationId) => covers(made, locationId));
        return { suspension: view(made), refused: null };
      }
      const s = db.reviewSuspensions.find((kept) => kept.id === change.id);
      if (!s) return null;
      if (s.lifted_at !== null) return { suspension: view(s), refused: "lifted" };
      if (change.step === "reinstate") {
        if (db.reviewIncidents.some((i) => i.suspension_id === s.id && !i.closed_at))
          return { suspension: view(s), refused: "incident" };
        if (s.final && change.reason !== "in_error")
          return { suspension: view(s), refused: "final" };
      }
      const waiting = open(s);
      if (change.step === "reject" && !waiting)
        return { suspension: view(s), refused: "no_appeal" };
      if (waiting)
        Object.assign(waiting, {
          decided_at: now(),
          reason: change.reason,
          outcome: change.step === "reject" ? "rejected" : "reinstated",
        });
      if (change.step === "reinstate")
        Object.assign(s, { lifted_at: now(), lift_reason: change.reason });
      return { suspension: view(s), refused: null };
    },

    at(locationId: string): OwnReviewSuspension[] {
      const organization = db.locations.find((l) => l.id === locationId)?.organization_id;
      const reaching = db.reviewSuspensions.filter((s) => covers(s, locationId));
      const own = (s: ReviewSuspensionRow) =>
        s.scope === "service" || s.organization_id === organization;
      const shown = reaching
        .filter((s) => own(s) && recent(s))
        .sort(latest)
        .map((s) => ({
          id: s.id,
          scope: s.scope,
          location_id: s.location_id,
          reason: s.reason,
          suspended_at: s.suspended_at,
          lifted_at: s.lifted_at,
          lift_reason: s.lift_reason,
          can_appeal: s.scope !== "service" && s.lifted_at === null && !open(s),
          appeals: appealsOf(s),
        }));
      if (!reaching.some((s) => !own(s) && s.lifted_at === null)) return shown;
      return [
        ...shown,
        {
          id: null,
          scope: "business",
          location_id: null,
          reason: null,
          suspended_at: null,
          lifted_at: null,
          lift_reason: null,
          can_appeal: false,
          appeals: [],
        },
      ];
    },

    /** Null where `owns` does not hold for the organization it was made against. */
    appeal(
      id: string,
      statement: string,
      owns: (organizationId: string) => boolean,
    ): ReviewAppealed | null {
      const s = db.reviewSuspensions.find((kept) => kept.id === id);
      if (!s?.organization_id || !owns(s.organization_id)) return null;
      if (s.lifted_at !== null) return "lifted";
      const said = statement.trim();
      if (said.length < 20 || said.length > 2000 || /[^@\s]+@[^@\s]+\.[^@\s]+/.test(said))
        return "unusable";
      if (open(s)) return "open";
      s.appeals.unshift({
        statement: said,
        submitted_at: now(),
        due_at: sameTimeAfter(now(), 5, true, "America/New_York"),
        decided_at: null,
        outcome: null,
        reason: null,
      });
      return "received";
    },
  };
}
