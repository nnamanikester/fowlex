/** The wallet table's columns the database orders by (in or out and the balance are worked out). Client-safe. */
export const WALLET_SORTS = ["what", "when", "amount", "charges"] as const;
export type WalletSort = (typeof WALLET_SORTS)[number];
