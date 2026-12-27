import type { Outgoing } from "@/lib/offline/outbox";
import { defaultName, type PriceDraft, type PriceOption } from "@/lib/shop/prices";

/*
 * The price list changed with no signal (docs/offline.md, "Settings, account and help"): until it
 * sends, a sale on this phone sells at the new prices, as the server will once it lands.
 */
export const SHOP = "/api/shop";

/** The prices as a price list saved on this phone has them (the latest waiting), or null. */
export function waitingPrices(queued: Outgoing[]): PriceOption[] | null {
  const change = [...queued].reverse().find((q) => q.url === SHOP && Array.isArray(q.body.prices));
  if (!change) return null;
  return (change.body.prices as PriceDraft[])
    .filter((p) => typeof p.priceKobo === "number")
    .map((p, i) => ({
      id: p.id ?? `on-phone-${i}`,
      name: p.name?.trim() || defaultName(p.pricing),
      pricing: p.pricing,
      priceKobo: p.priceKobo!,
    }));
}
