import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { PayView } from "./_components/pay-view";
import { BrandStyle } from "@/components/brand-style";
import { paletteFor } from "@/lib/brand/palette";
import { payLinkUnavailable, payPage, returnFromCheckout } from "@/lib/collections/service";
import { UnavailablePage } from "@/components/kit/unavailable-page";
import { BusyPage } from "@/components/kit/busy-page";
import { RULES } from "@/lib/rate-limit";
import { pageWait } from "@/lib/rate-limit/page";
import { paystackMode } from "@/lib/paystack/client";

/** The tab says whose bill it is, in the business's own name. */
export async function generateMetadata({ params }: PageProps<"/pay/[token]">): Promise<Metadata> {
  await connection();
  const data = await payPage((await params).token);
  return {
    title: data ? { absolute: `Pay ${data.farm.name}` } : "Pay your invoice",
    robots: { index: false },
  };
}

/**
 * An invoice's pay link: the bill, what's left, and paying it by card, bank app, USSD or
 * transfer. No sign-in. Coming back from Paystack's checkout, the payment is confirmed first.
 */
export default function PayLinkPage({ params, searchParams }: PageProps<"/pay/[token]">) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-charcoal" />}>
      <Pay params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Pay({ params, searchParams }: Pick<PageProps<"/pay/[token]">, "params" | "searchParams">) {
  await connection();
  const { token } = await params;
  const { reference } = await searchParams;
  const wait = await pageWait(RULES.payPageIp);
  if (wait) return <BusyPage retryAfter={wait} />;
  // Back from checkout: Paystack says whether the money came in, never the address bar.
  const closed = await payLinkUnavailable(token);
  if (closed) return <UnavailablePage name={closed} />;
  const returned = typeof reference === "string" ? await returnFromCheckout(token, reference) : null;
  const data = await payPage(token);
  if (!data)
    return (
      <main className="grid min-h-dvh place-items-center bg-canvas px-4 text-center">
        <div className="max-w-sm space-y-2">
          <h1 className="text-2xl font-bold text-fg-heading">This pay link doesn&apos;t work</h1>
          <p className="text-fg-muted">Ask the farm to send you a new one.</p>
        </div>
      </main>
    );
  return (
    <>
      <BrandStyle palette={paletteFor(data)} publicPage />
      <PayView data={data} returned={returned} simulated={paystackMode() === "simulated"} />
    </>
  );
}
