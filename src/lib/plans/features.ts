/**
 * What a business's plan includes. Plans and their catalog arrive in phase 3; until then every
 * business has every feature. Each feature that a plan may leave out is named here, and checked
 * with planAllows() where it applies, so the catalog only has to fill this in.
 */
export const FEATURES = [
  /** The business's own colours on its emails, PDFs, order, pay and portal pages, and dashboard. */
  "brandColours",
] as const;
export type Feature = (typeof FEATURES)[number];

/** The business whose plan planAllows() checks (its record, once it carries a plan). */
export type PlanHolder = object | null | undefined;

/** Whether the business's plan includes the feature. Every plan includes everything, for now. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function planAllows(business: PlanHolder, feature: Feature): boolean {
  return true;
}
