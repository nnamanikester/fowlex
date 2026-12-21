/**
 * The supplier list's columns that sort the whole list (`?sort=&dir=`), client-safe. Only stored
 * fields sort in the database; the money columns are worked out a page at a time, so they don't.
 */
export const SUPPLIER_SORTS = ["name"] as const;
export type SupplierSort = (typeof SUPPLIER_SORTS)[number];

/** The stored field each sortable column orders by. */
export const SUPPLIER_SORT_FIELDS: Record<SupplierSort, string> = { name: "name" };
