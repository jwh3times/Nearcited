import type { ReviewAlert } from "@nearcited/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Email } from "../src/email/report";
import {
  buildReviewAlertEmail,
  sendReviewDigest,
  type Watching,
  watchReviewRequests,
} from "../src/review-monitor";
import { createMemoryDb, type MemoryDb, memoryStore } from "./memory-store";

/** Telling the operator what the sweep found (ADR 0043), over the in-memory store. */

let db: MemoryDb;
let sent: { to: string[]; email: Email }[];
let failing: boolean;
const error = vi.spyOn(console, "error");
const warn = vi.spyOn(console, "warn");

const watching = (change: Partial<Watching> = {}): Watching => ({
  store: memoryStore(db, null),
  to: "desk@example.com",
  send: async (to, email) => {
    if (failing) throw new Error("mail is down");
    sent.push({ to, email });
  },
  appUrl: "https://app.example.com/",
  stopKey: "s".repeat(64),
  ...change,
});
/** An address nobody deleted in time. */
const overdue = () =>
  db.reviewAddresses.set("late", {
    address: "jane@example.test",
    location: crypto.randomUUID(),
    delete_at: "2026-12-27T14:00:00.000Z",
  });

beforeEach(() => {
  db = createMemoryDb();
  db.now = "2026-12-27T15:00:00.000Z";
  sent = [];
  failing = false;
  error.mockReset();
  warn.mockReset();
});
afterEach(() => {
  expect(JSON.stringify([sent, error.mock.calls, warn.mock.calls])).not.toContain("example.test");
});

describe("an alert", () => {
  it("goes to the operator and the log at once, and only once", async () => {
    await watchReviewRequests(watching());
    expect(sent).toEqual([]);
    overdue();
    await watchReviewRequests(watching());
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toEqual(["desk@example.com"]);
    expect(sent[0]?.email.subject).toBe("Urgent: review requests paused");
    expect(sent[0]?.email.text).toContain("was not deleted in time");
    expect(sent[0]?.email.text).toContain("Review requests are paused for every business.");
    expect(sent[0]?.email.text).toContain("https://app.example.com/operator");
    expect(error).toHaveBeenCalledOnce();
    await watchReviewRequests(watching());
    expect(sent).toHaveLength(1);
    expect(error).toHaveBeenCalledOnce();
  });

  it("is sent again when the email fails, and the pause does not wait for it", async () => {
    overdue();
    failing = true;
    await watchReviewRequests(watching());
    expect(db.reviewIncidents).toMatchObject([{ kind: "overdue_deletion", alerted_at: null }]);
    failing = false;
    await watchReviewRequests(watching());
    expect(sent).toHaveLength(1);
    expect(db.reviewIncidents[0]?.alerted_at).toBe(db.now);
  });

  it("reaches the log where nothing can be emailed, and is not taken as told", async () => {
    overdue();
    await watchReviewRequests(watching({ to: null }));
    await watchReviewRequests(watching({ send: undefined }));
    expect(error).toHaveBeenCalledTimes(2);
    expect(db.reviewIncidents[0]?.alerted_at).toBeNull();
    await watchReviewRequests(watching());
    expect(sent).toHaveLength(1);
  });

  it("goes out even when what waits could not be ended", async () => {
    overdue();
    const store = memoryStore(db, null);
    store.containReviews = async () => {
      throw new Error("locked");
    };
    await watchReviewRequests(watching({ store }));
    expect(sent).toHaveLength(1);
  });

  it("puts a suspension before a pause", () => {
    const alert = (kind: ReviewAlert["kind"], severity: ReviewAlert["severity"]): ReviewAlert => ({
      id: crypto.randomUUID(),
      kind,
      severity,
      scope: severity === "critical" ? "service" : "location",
    });
    const { subject, text } = buildReviewAlertEmail(
      [alert("duplicate", "critical"), alert("eligibility", "high")],
      "https://app.example.com",
    );
    expect(subject).toBe("Critical: review requests suspended");
    expect(text).toContain("Review requests are suspended for every business.");
    expect(text).toContain("Review requests are paused for one location.");
  });
});

describe("the daily digest", () => {
  it("does not hold up the rest of the day's work when it fails", async () => {
    db.reviewAdvisories.push({
      kind: "quarter",
      organization: null,
      location_id: null,
      location: null,
    });
    failing = true;
    await expect(sendReviewDigest(watching())).resolves.toBeUndefined();
    const store = memoryStore(db, null);
    store.reviewDigest = async () => {
      throw new Error("unreachable");
    };
    await expect(sendReviewDigest(watching({ store }))).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledTimes(2);
  });

  it("says nothing on a quiet day", async () => {
    await sendReviewDigest(watching());
    expect(sent).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("counts what deserves a look, and lists what is open, with no business named", async () => {
    const renewal = { kind: "renewal" as const, location_id: null, location: "Joe’s Pizza" };
    db.reviewAdvisories.push(
      { ...renewal, organization: "Joe’s group" },
      { ...renewal, organization: "Kim’s group" },
      { kind: "exclusions", organization: "Joe’s group", location_id: null, location: null },
    );
    await sendReviewDigest(watching());
    const text = sent[0]?.email.text ?? "";
    expect(text).toContain("2: verification or agreement due for renewal");
    expect(text).toContain("1: leaving out an unusual share of customers");
    expect(text).not.toContain("Still open");
    expect(text).not.toMatch(/Joe|Kim/);

    db.reviewAdvisories.length = 0;
    overdue();
    await watchReviewRequests(watching());
    await sendReviewDigest(watching());
    expect(sent.at(-1)?.email.text).toContain("Still open:\n  A customer’s information was not");
    await sendReviewDigest(watching({ send: undefined }));
    expect(warn).toHaveBeenCalledOnce();

    // One that is closed is no longer open, whatever else there is to say.
    for (const incident of db.reviewIncidents) incident.closed_at = db.now ?? null;
    db.reviewAdvisories.push({ ...renewal, organization: "Joe’s group" });
    await sendReviewDigest(watching());
    expect(sent.at(-1)?.email.text).toContain("Worth a look:");
    expect(sent.at(-1)?.email.text).not.toContain("Still open");
  });
});
