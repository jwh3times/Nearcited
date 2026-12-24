import type { PrivacyHelp } from "@nearcited/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { formatDate, listOf } from "../lib/format";
import { PRIVACY_EMAIL } from "../lib/legal";

/** A calendar day, which no time zone moves. */
const calendarDay = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });

const NEEDS: Record<PrivacyHelp[number]["kind"], string> = {
  access: "A customer asked to see what we hold about them.",
  correction: "A customer says a record of ours is wrong.",
  deletion: "A customer asked us to delete what we hold about them.",
};

/** Shown to an owner only while a privacy request waits on them. It names no customer. */
export function PrivacyHelpNotice({ organizationId }: { organizationId: string }) {
  // Only an owner is told, and only an owner's account carries its billing.
  const account = useQuery({
    queryKey: ["account", organizationId],
    queryFn: () => api.organizationAccount(organizationId),
  });
  const { data } = useQuery({
    queryKey: ["privacy-help", organizationId],
    queryFn: () => api.privacyHelp(organizationId),
    enabled: account.data?.billing != null,
    refetchInterval: 60_000,
  });
  return data?.requests.map((request) => (
    <section key={request.id} className="card set-card" aria-label="Privacy request">
      <h2 className="set-title">We need your help with a privacy request</h2>
      <p>
        {request.subject === "visit" && request.days.length > 0
          ? `A customer says they weren’t the person who visited ${request.business ?? "your business"} on ${listOf(request.days.map(calendarDay))}. Check who you gave a review link to that day.`
          : `${NEEDS[request.kind]} It concerns ${request.business ?? "your business"}.`}
      </p>
      <p>
        Write to <a href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</a> by{" "}
        {formatDate(request.due_at)} with the reference {request.id}. Don’t send customer details,
        and don’t contact the customer about it.
      </p>
    </section>
  ));
}
