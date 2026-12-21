/**
 * The columns the console's Subscriptions desk sorts the whole list by, each one the database
 * orders (src/lib/billing/desk.ts): the business's name, the status, the next charge. Client-safe:
 * the screen offers only these.
 */
export const DESK_SORTABLE = ["business", "status", "next"] as const;
export type DeskSort = (typeof DESK_SORTABLE)[number];
