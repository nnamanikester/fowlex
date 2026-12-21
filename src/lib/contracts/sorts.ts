/**
 * The contract list's columns that sort the whole list (`?sort=&dir=`), client-safe. Only stored
 * fields sort in the database; the customer's name, deliveries and what's owed are worked out a
 * page at a time, so they don't.
 */
export const CONTRACT_SORTS = ["status", "price", "minimum", "runs"] as const;
export type ContractSort = (typeof CONTRACT_SORTS)[number];

/** The stored field(s) each sortable column orders by. */
export const CONTRACT_SORT_FIELDS: Record<ContractSort, string | string[]> = {
  status: "status",
  price: "priceKobo",
  minimum: "minBirds",
  runs: "endDate",
};
