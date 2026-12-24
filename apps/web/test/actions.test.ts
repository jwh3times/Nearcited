import type { Action, LocationActions } from "@nearcited/shared";
import { describe, expect, it } from "vitest";
import {
  actionState,
  actionsQuery,
  actionText,
  approvableTogether,
  approveAllLabel,
  END_ASK,
  editable,
  giveAsk,
  hasActions,
  isMarkup,
  isPage,
  kindTag,
  mayTakeBack,
  pageAddress,
  permissionShown,
  readyLine,
  replacedLabel,
  TAKE_BACK_ASK,
  whatItReplaced,
  writtenBy,
} from "../src/lib/actions";

const action = (extra: Partial<Action> = {}): Action => ({
  id: "ac000000-0000-4000-8000-000000000001",
  location_id: "10000000-0000-4000-8000-000000000001",
  kind: "sample",
  connection_id: "c0000000-0000-4000-8000-000000000001",
  summary: "Set the opening line of Sample listing: Riverside",
  seen: { text: null },
  seen_dropped_at: null,
  proposed_text: "Joe's Pizza in Raleigh: open every day.",
  written_by: "rule",
  status: "proposed",
  proposed_at: "2026-10-12T09:00:00.000Z",
  lapses_at: "2026-10-26T09:00:00.000Z",
  due_at: null,
  approved_by_email: null,
  approved_at: null,
  approved_text: null,
  declined_by_email: null,
  declined_at: null,
  decline_reason: null,
  done_at: null,
  failed_at: null,
  failure: null,
  lapsed_at: null,
  lapse_reason: null,
  retry_of: null,
  takes_back: null,
  approved_under: null,
  approved_under_by_email: null,
  approved_under_at: null,
  always_asks: false,
  ...extra,
});
const day = (iso: string) => iso.slice(0, 10);
const found = (extra: Partial<LocationActions> = {}): LocationActions => ({
  waiting: [],
  record: [],
  held: false,
  permissions: [],
  permission_included: false,
  may_change_permission: false,
  ...extra,
});

describe("hasActions", () => {
  it("is false until it is known, and for a location nothing was ever proposed for", () => {
    expect(hasActions(undefined)).toBe(false);
    expect(hasActions(found())).toBe(false);
    expect(hasActions(found({ waiting: [action()] }))).toBe(true);
    expect(hasActions(found({ record: [action({ status: "declined" })] }))).toBe(true);
  });
});

describe("actionsQuery", () => {
  const interval = (record: Action[]) =>
    actionsQuery("10000000-0000-4000-8000-000000000001").refetchInterval({
      state: { data: found({ record }) },
    });

  it("asks again while the worker is carrying one out, and not otherwise", () => {
    expect(interval([action({ status: "done" })])).toBe(false);
    expect(interval([action({ status: "approved" })])).toBe(2000);
    expect(
      actionsQuery("10000000-0000-4000-8000-000000000001").refetchInterval({ state: {} }),
    ).toBe(false);
  });
});

describe("actionText and writtenBy", () => {
  it("is what was approved, which is the proposal unless a member changed it", () => {
    expect(actionText(action())).toBe("Joe's Pizza in Raleigh: open every day.");
    expect(actionText(action({ approved_text: "Open late on Fridays." }))).toBe(
      "Open late on Fridays.",
    );
    expect(actionText(action({ proposed_text: null }))).toBeNull();
  });

  it("says whether a rule or a model wrote it", () => {
    expect(writtenBy(action())).toBe("Composed by rule from this location's details");
    expect(writtenBy(action({ written_by: "model" }))).toBe("Written by a model");
  });
});

describe("actionState", () => {
  const approved = {
    approved_by_email: "owner@example.com",
    approved_at: "2026-10-13T09:00:00.000Z",
  };

  it("says how long one waits", () => {
    expect(actionState(action(), day)).toBe("Waiting for a yes until 2026-10-26.");
  });

  it("says when one always waits for a yes", () => {
    expect(actionState(action({ always_asks: true }), day)).toBe(
      "Waiting for a yes until 2026-10-26. This kind always waits for a yes, whatever permission is standing.",
    );
  });

  it("says what was done under standing permission, and who gave it when", () => {
    expect(
      actionState(
        action({
          status: "done",
          done_at: "2026-10-20T09:01:00.000Z",
          approved_at: "2026-10-20T09:00:00.000Z",
          approved_under: "5e000000-0000-4000-8000-000000000001",
          approved_under_by_email: "owner@example.com",
          approved_under_at: "2026-10-18T09:00:00.000Z",
        }),
        day,
      ),
    ).toBe(
      "Done on 2026-10-20 without waiting for a yes, under the standing permission owner@example.com gave on 2026-10-18.",
    );
  });

  it("says who approved it, whether they changed it, and what became of it", () => {
    expect(actionState(action({ status: "approved", ...approved }), day)).toBe(
      "Approved by owner@example.com. Being carried out.",
    );
    expect(
      actionState(
        action({ status: "done", done_at: "2026-10-13T09:01:00.000Z", ...approved }),
        day,
      ),
    ).toBe("Done on 2026-10-13. Approved by owner@example.com.");
    expect(
      actionState(
        action({
          status: "done",
          done_at: "2026-10-13T09:01:00.000Z",
          ...approved,
          approved_text: "Changed",
        }),
        day,
      ),
    ).toBe("Done on 2026-10-13. Approved by owner@example.com, who changed the text.");
    expect(
      actionState(
        action({
          status: "failed",
          failed_at: "2026-10-13T10:00:00.000Z",
          failure: "The outside service is down.",
          ...approved,
        }),
        day,
      ),
    ).toBe("Failed on 2026-10-13: The outside service is down. Approved by owner@example.com.");
  });

  it("says who declined it and why, when they said", () => {
    const declined = {
      status: "declined" as const,
      declined_by_email: "owner@example.com",
      declined_at: "2026-10-13T09:00:00.000Z",
    };
    expect(actionState(action(declined), day)).toBe("Declined by owner@example.com on 2026-10-13.");
    expect(actionState(action({ ...declined, decline_reason: "We close on Mondays." }), day)).toBe(
      "Declined by owner@example.com on 2026-10-13: We close on Mondays.",
    );
  });

  it("tells the two ways of lapsing apart", () => {
    expect(
      actionState(
        action({
          status: "lapsed",
          lapse_reason: "expired",
          lapsed_at: "2026-10-26T09:00:00.000Z",
        }),
        day,
      ),
    ).toBe("Lapsed on 2026-10-26: nobody answered in fourteen days.");
    expect(
      actionState(
        action({
          kind: "review_request",
          status: "lapsed",
          lapse_reason: "suspended",
          lapsed_at: "2026-12-24T09:00:00.000Z",
        }),
        day,
      ),
    ).toBe("Not sent: Nearcited suspended review requests on 2026-12-24. It stays cancelled.");
    expect(
      actionState(action({ status: "lapsed", lapse_reason: "out_of_date", ...approved }), day),
    ).toBe(
      "Not done: what it would have replaced had changed since it was proposed. Approved by owner@example.com.",
    );
  });
});

describe("whatItReplaced", () => {
  it("is what was there, or says in the record that nothing was", () => {
    expect(whatItReplaced(action({ seen: { text: "The old line" } }), day)).toBe("The old line");
    expect(whatItReplaced(action({ seen: { text: null } }), day)).toBe("Nothing was there.");
  });

  it("is nothing to show for an action that read nothing", () => {
    expect(whatItReplaced(action({ seen: null }), day)).toBeNull();
  });

  it("says when it was dropped, once it could be kept no longer", () => {
    expect(
      whatItReplaced(action({ seen: null, seen_dropped_at: "2026-11-11T09:00:00.000Z" }), day),
    ).toBe("No longer kept. It was dropped on 2026-11-11.");
  });
});

describe("actionState for an action that was out of date", () => {
  const lapsed = (extra: Partial<Action>) =>
    actionState(
      action({
        status: "lapsed",
        lapse_reason: "out_of_date",
        lapsed_at: "2026-10-20T09:00:00.000Z",
        ...extra,
      }),
      day,
    );

  it("says the thing had changed, and who had approved it", () => {
    expect(lapsed({ approved_by_email: "alice@example.com", approved_at: "2026-10-13" })).toBe(
      "Not done: what it would have replaced had changed since it was proposed. Approved by alice@example.com.",
    );
  });

  it("still says so when what it replaced was dropped long afterwards", () => {
    expect(
      lapsed({
        approved_by_email: "alice@example.com",
        approved_at: "2026-10-13",
        seen: null,
        seen_dropped_at: "2026-11-11T09:00:00.000Z",
      }),
    ).toContain("had changed since it was proposed");
  });

  it("says it could not be checked when what it replaced was dropped first", () => {
    const dropped = { seen: null, seen_dropped_at: "2026-10-20T09:00:00.000Z" };
    // Nobody had answered: there is no approver to name.
    expect(lapsed(dropped)).toBe(
      "Not done: what it would have replaced could no longer be kept, so it could not be checked.",
    );
    expect(
      lapsed({ ...dropped, approved_by_email: "bob@example.com", approved_at: "2026-10-13" }),
    ).toBe(
      "Not done: what it would have replaced could no longer be kept, so it could not be checked. Approved by bob@example.com.",
    );
  });
});

describe("what a member may do with what an action puts there", () => {
  it("is change it first for the sample kind, and not for the details block, which is shown as code", () => {
    expect(editable(action())).toBe(true);
    expect(isMarkup(action())).toBe(false);
    expect(editable(action({ kind: "wordpress_details" }))).toBe(false);
    expect(isMarkup(action({ kind: "wordpress_details" }))).toBe(true);
  });

  it("says who asked for one to be taken back, not who approved it", () => {
    expect(
      actionState(
        action({
          status: "done",
          done_at: "2026-10-14T09:00:00.000Z",
          approved_by_email: "bob@example.com",
          takes_back: "ac000000-0000-4000-8000-000000000002",
        }),
        day,
      ),
    ).toBe("Done on 2026-10-14. Asked for by bob@example.com.");
  });
});

describe("a page's copy in an action", () => {
  it("is prose a member may change, published at the address its title makes", () => {
    const page = action({ kind: "wordpress_page" });
    expect(isPage(page)).toBe(true);
    expect(editable(page)).toBe(true);
    expect(isMarkup(page)).toBe(false);
    expect(pageAddress(page, "Late-night pizza in Raleigh, NC\n\nWe bake.")).toBe(
      "/late-night-pizza-in-raleigh-nc/ on your site",
    );
  });

  it("is the same on an answer subdomain, where the address has no closing slash", () => {
    const page = action({ kind: "hosted_page" });
    expect(isPage(page)).toBe(true);
    expect(editable(page)).toBe(true);
    expect(isMarkup(page)).toBe(false);
    expect(pageAddress(page, "Late-night pizza in Raleigh, NC\n\nWe bake.")).toBe(
      "/late-night-pizza-in-raleigh-nc on your answer subdomain",
    );
  });
});

describe("permissionShown", () => {
  const standing = {
    id: "5e000000-0000-4000-8000-000000000001",
    kind: "sample" as const,
    given_by_email: "owner@example.com",
    given_at: "2026-10-18T09:00:00.000Z",
    ended_at: null,
    ended_by_email: null,
    end_reason: null,
    ended_by_action: null,
  };
  const owner = { permission_included: true, may_change_permission: true };

  it("offers it to an owner or admin once three count, where the plan includes it", () => {
    expect(permissionShown({ kind: "sample", counted: 2, standing: null }, owner)).toBeNull();
    expect(permissionShown({ kind: "sample", counted: 3, standing: null }, owner)).toBe("offered");
    expect(
      permissionShown(
        { kind: "sample", counted: 3, standing: null },
        { ...owner, permission_included: false },
      ),
    ).toBeNull();
    expect(
      permissionShown(
        { kind: "sample", counted: 3, standing: null },
        { ...owner, may_change_permission: false },
      ),
    ).toBeNull();
  });

  it("shows one that stands to everybody", () => {
    expect(
      permissionShown(
        { kind: "sample", counted: 3, standing },
        { permission_included: true, may_change_permission: false },
      ),
    ).toBe("standing");
  });
});

describe("review requests on the Actions tab", () => {
  const request = (extra: Partial<Action> = {}) =>
    action({
      kind: "review_request",
      summary: "Ask j•••@example.org for a review on Google",
      lapses_at: "2026-11-10T15:00:00.000Z",
      ...extra,
    });

  it("require group approval even for the last review request", () => {
    const listed = [
      request({ id: "ac000000-0000-4000-8000-000000000001", proposed_text: null }),
      action({ id: "ac000000-0000-4000-8000-000000000002", kind: "hosted_page" }),
      request({ id: "ac000000-0000-4000-8000-000000000003", proposed_text: null }),
    ];
    expect(approvableTogether(listed).map((kept) => kept.id)).toEqual([
      "ac000000-0000-4000-8000-000000000001",
      "ac000000-0000-4000-8000-000000000003",
    ]);
    expect(approvableTogether(listed.slice(0, 2))).toEqual([listed[0]]);
  });

  it("offer no take-back once sent, where a page may be taken back", () => {
    expect(mayTakeBack(request({ status: "done" }), false)).toBe(false);
    expect(mayTakeBack(action({ kind: "hosted_page", status: "done" }), false)).toBe(true);
    expect(mayTakeBack(action({ kind: "hosted_page", status: "done" }), true)).toBe(false);
    expect(mayTakeBack(action({ kind: "hosted_page", status: "failed" }), false)).toBe(false);
  });

  it("say when an approved one goes, and that an unanswered one lapsed a week after the job", () => {
    expect(
      actionState(
        request({
          status: "approved",
          approved_by_email: "bob@example.com",
          approved_at: "2026-11-04T03:40:00.000Z",
          due_at: "2026-11-04T15:00:00.000Z",
        }),
        day,
      ),
    ).toBe(
      "Approved by bob@example.com. Goes on 2026-11-04, at 10:00 in this location's time zone.",
    );
    expect(
      actionState(
        request({
          status: "lapsed",
          lapse_reason: "expired",
          lapsed_at: "2026-11-10T15:00:00.000Z",
        }),
        day,
      ),
    ).toBe("Lapsed on 2026-11-10: nobody answered within a week of the job.");
  });
});

describe("what the Actions tab says about each proposal", () => {
  it("tags a proposal with its kind", () => {
    expect(kindTag("wordpress_page")).toBe("Publish a page");
    expect(kindTag("hosted_page")).toBe("Publish a page");
    expect(kindTag("review_request")).toBe("Review request");
    expect(kindTag("wordpress_details")).toBe("Business details");
    expect(kindTag("sample")).toBe("Sample listing");
  });

  it("says how many review requests are ready to approve at once, and its button says so too", () => {
    expect(readyLine(3)).toBe("3 review requests are ready");
    expect(approveAllLabel).toBe("Approve all eligible requests");
  });

  it("calls what was there what it replaced only once the action was done", () => {
    expect(replacedLabel(action({ status: "done" }))).toBe("What it replaced");
    expect(replacedLabel(action({ status: "failed" }))).toBe("What was there");
    expect(replacedLabel(action({ status: "declined" }))).toBe("What was there");
  });
});

describe("the questions the Actions tab asks first", () => {
  it("asks before ending standing permission", () => {
    expect(END_ASK).toEqual({
      title: "Switch this off?",
      body: "Anything of this kind not yet carried out waits for a yes again.",
      confirm: "Switch it off",
    });
  });

  it("asks before giving it, naming what it lets Nearcited do", () => {
    expect(giveAsk("review_request")).toEqual({
      title:
        "Let Nearcited send review requests to your customers without waiting for a yes, at every location of your organization?",
      body: "Your organization's owners are told of each one afterwards, and an owner or admin can switch this off at any time.",
      confirm: "Do these without asking",
    });
  });

  it("asks before taking an action back", () => {
    expect(TAKE_BACK_ASK).toEqual({
      title: "Take this back?",
      body: "Nearcited will put back what was there before, as long as nobody has changed it since. Your organization's owners are told, as for anything else Nearcited does.",
      confirm: "Take it back",
    });
  });
});
