/**
 * The columns the console's Businesses list sorts the whole list by, each a field the database
 * orders (src/lib/admin/businesses.ts): its name, and when it joined. Client-safe: the screen
 * offers only these.
 */
export const DIRECTORY_SORTABLE = ["name", "joined"] as const;
export type DirectorySort = (typeof DIRECTORY_SORTABLE)[number];
