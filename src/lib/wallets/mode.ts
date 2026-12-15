import type { WalletMode } from "@/models/wallet";

/**
 * Which wallets this server's money lands in: `live` only with Paystack's live secret key
 * (`sk_live_…`); test keys, the simulator and no Paystack at all are `test`, so test money can
 * never count in a live total. Read straight from the environment (as src/lib/paystack/client.ts
 * paystackMode does) so data migrations, which run outside the server, see the same mode.
 */
export function walletMode(env: Record<string, string | undefined> = process.env): WalletMode {
  return (env.PAYSTACK_SECRET_KEY ?? "").startsWith("sk_live_") ? "live" : "test";
}
