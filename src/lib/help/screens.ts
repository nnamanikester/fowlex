/**
 * Which guide each screen's "How this works" link opens (src/components/help/help-link.tsx): for
 * every screen a guide lists in `pages`, the first such guide this role may read, in the help
 * centre's order (topic, then each guide's place). A screen no guide lists has no link. Pure, so the
 * server and the tests work it out the same way.
 */
import { forRole, HELP_CATEGORY_KEYS, type HelpCategory, HELP_SCREENS, type HelpScreen } from "./catalog";

export type ScreenGuide = { slug: string; title: string; summary: string };
export type ScreenGuides = Partial<Record<HelpScreen, ScreenGuide>>;

type Listed = ScreenGuide & {
  category: string;
  order?: number;
  pages?: readonly string[];
  roles?: readonly string[] | null;
};

/** Guides in the help centre's order: topic by the catalog, then their place, then title. */
export const inHelpOrder = <T extends { category: string; order?: number; title: string }>(a: T, b: T) =>
  HELP_CATEGORY_KEYS.indexOf(a.category as HelpCategory) - HELP_CATEGORY_KEYS.indexOf(b.category as HelpCategory) ||
  (a.order ?? 0) - (b.order ?? 0) ||
  a.title.localeCompare(b.title);

/** Each screen's guide for `role`, from the published guides. */
export function screenGuides(guides: readonly Listed[], role: string): ScreenGuides {
  const map: ScreenGuides = {};
  for (const g of [...guides].filter((g) => forRole(g.roles, role)).sort(inHelpOrder))
    for (const page of g.pages ?? [])
      if (page in HELP_SCREENS && !map[page as HelpScreen])
        map[page as HelpScreen] = { slug: g.slug, title: g.title, summary: g.summary };
  return map;
}

/**
 * The screen a path is (for a layout that holds several pages, like Settings): the longest screen
 * key the path is or sits under. "/settings/users/x" → "/settings/users". Null for none.
 */
export function screenOfPath(pathname: string): HelpScreen | null {
  let best: HelpScreen | null = null;
  for (const key of Object.keys(HELP_SCREENS) as HelpScreen[]) {
    if (!key.startsWith("/")) continue;
    const under = key === "/" ? pathname === "/" : pathname === key || pathname.startsWith(`${key}/`);
    if (under && (!best || key.length > best.length)) best = key;
  }
  return best;
}
