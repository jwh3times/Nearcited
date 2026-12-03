import { placeOf } from "./locations";

interface Listed {
  id: string;
  name: string;
  city: string;
  region: string | null;
}

/** What the location switcher's button shows: a mark, a title, and the line under it. */
export interface SwitcherFace {
  /** The location's initials, or how many locations there are. Decoration: hidden from readers. */
  mark: string;
  /** Whether it names a location, which its mark is coloured for. */
  atLocation: boolean;
  title: string;
  sub: string;
}

/** Up to two initials from a name's first two words, "?" when it has no letter or digit. */
export function initialsOf(name: string): string {
  const firsts = name
    .split(/\s+/)
    .map((word) => word.match(/[\p{L}\p{N}]/u)?.[0])
    .filter((first): first is string => first !== undefined);
  return firsts.length === 0 ? "?" : firsts.slice(0, 2).join("").toUpperCase();
}

/**
 * The switcher on a location's page names the location, its place and its place in the list
 * ("2 of 4"). Anywhere else, or before the list has the open location, it reads All locations
 * and the organization.
 */
export function switcherFor(
  locations: readonly Listed[],
  openId: string | undefined,
  organizationName: string,
): SwitcherFace {
  const index = openId === undefined ? -1 : locations.findIndex(({ id }) => id === openId);
  const open = locations[index];
  if (!open) {
    return {
      mark: String(locations.length),
      atLocation: false,
      title: "All locations",
      sub: organizationName,
    };
  }
  return {
    mark: initialsOf(open.name),
    atLocation: true,
    title: open.name,
    sub: `${placeOf(open)} · ${index + 1} of ${locations.length}`,
  };
}
