/** A stock item used, in its own unit (3 sachets, 2 litres, 4 bags). */
export type Supply = { itemId: string; quantity: number };
export const MAX_SUPPLIES = 20;
/**
 * What a log can take from stock besides feed: the counted kinds and small equipment. Drugs and
 * vaccines are given to a batch through its health record (Phase 14), so the dose and the days
 * before the birds can go for meat are kept; eggs and chicks come and go on their own.
 */
export const SUPPLY_CATEGORIES = ["litter", "disinfectant", "fuel", "packaging", "equipment", "other"] as const;
