import type { ComponentType } from "react";
import { legalDay, type PolicyVersion, versionsOn, writtenDay } from "../../lib/policies";
import { LegalPage } from "./LegalPage";

/** A version of a policy with its words. */
export interface PolicyText extends PolicyVersion {
  summary: string;
  Body: ComponentType;
}

interface PolicyPageProps {
  title: string;
  /** Where the current version is. Every other one is at its day under it. */
  path: string;
  versions: readonly PolicyText[];
  /** The day in the address, or nothing for the current version. */
  requested?: string;
  today?: string;
}

/** A policy as it stands today, one that was replaced, or one announced for a later day. */
export function PolicyPage({
  title,
  path,
  versions,
  requested,
  today = legalDay(),
}: PolicyPageProps) {
  const { published, current, next } = versionsOn(versions, today);
  const version = requested
    ? published.find((candidate) => candidate.effective_on === requested)
    : current;
  const toCurrent = <a href={path}>current {title.toLowerCase()}</a>;
  if (!version)
    return (
      <LegalPage
        title={title}
        dated="No such version"
        summary="There is no version with that date."
      >
        <p>Read the {toCurrent}.</p>
      </LegalPage>
    );

  const day = writtenDay(version.effective_on);
  const coming = version.effective_on > today;
  const replaced = !coming && version !== current;
  return (
    <LegalPage
      title={replaced ? `${title} (archived)` : title}
      dated={coming ? `Takes effect ${day}` : `Last updated ${day}`}
      summary={version.summary}
    >
      {replaced && <p>This version has been replaced. Read the {toCurrent}.</p>}
      {coming && (
        <p>
          This version takes effect on {day}. Until then the {toCurrent} applies.
        </p>
      )}
      {version === current && next && (
        <p role="note">
          A new version takes effect on {writtenDay(next.effective_on)}.{" "}
          <a href={`${path}/${next.effective_on}`}>Read the new version</a>.
        </p>
      )}
      <version.Body />
    </LegalPage>
  );
}
