"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Banknote } from "lucide-react";
import { toast } from "sonner";

import { type EggsOnHand, NO_EGGS, SellNowFlow } from "./sell-now-flow";
import { Fab } from "@/components/kit";
import { Button } from "@/components/ui/button";
import type { PriceOption } from "@/lib/shop/prices";
import { refreshWhenOnline, useOutbox } from "@/lib/offline/outbox";
import { lessSoldOnPhone } from "@/lib/sales/on-phone";
import { useChoices } from "@/components/offline/use-choices";

/** The Sales page's first action: sell to whoever's in front of you, one question at a time. */
export function SellNow({
  batches: onServer,
  prices: pricesOnServer,
  eggs: eggsOnServer = NO_EGGS,
  chicks: chicksOnServer = 0,
  customers = [],
  today,
  simulated,
}: {
  batches: React.ComponentProps<typeof SellNowFlow>["batches"];
  prices: PriceOption[];
  /** Trays of eggs in stock, and the farm's usual price a tray (null before any egg sale). */
  eggs?: EggsOnHand;
  /** Day-old chicks in stock. */
  chicks?: number;
  customers?: { id: string; name: string }[];
  today: string;
  simulated: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  // What's sold on this phone, waiting to send, comes off at once: "about" until the server agrees.
  const { queued } = useOutbox();
  const left = React.useMemo(
    () => lessSoldOnPhone(onServer, { trays: eggsOnServer.trays, chicks: chicksOnServer }, queued, today),
    [onServer, eggsOnServer.trays, chicksOnServer, queued, today],
  );
  const batches = left.batches;
  // The price list as this phone last saw it, when the page brought none (opened with no signal).
  const choices = useChoices();
  const prices = pricesOnServer.length
    ? pricesOnServer
    : (choices?.data.prices ?? []).map((p, i) => ({ id: `kept-${i}`, ...p }));
  const eggs = { ...eggsOnServer, trays: left.trays };
  const chicks = left.chicks;
  const free = batches.reduce((n, b) => n + b.free, 0);
  const none = !free && !eggs.trays && !chicks;
  const n = (x: number) => x.toLocaleString("en-NG");
  const onHand = [
    free ? `${n(free)} birds free` : "",
    eggs.trays ? `${n(eggs.trays)} tray${eggs.trays === 1 ? "" : "s"} of eggs` : "",
    chicks ? `${n(chicks)} day-old chick${chicks === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  return (
    <>
      <section className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-5 shadow-card sm:flex-row sm:items-center">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-subtle text-brand-fg" aria-hidden>
          <Banknote className="size-5" />
        </span>
        <div className="min-w-0 flex-1 space-y-0.5">
          <h2 className="text-lg font-bold text-fg-heading">Someone buying now?</h2>
          <p className="text-sm text-fg-muted">
            Sell to anyone in a few taps, no details needed: cash, transfer or pay later.{" "}
            <span className="num font-semibold text-fg">
              {none
                ? "Nothing free to sell."
                : `${left.about ? "About " : ""}${onHand.join(", ").replace(/, ([^,]*)$/, " and $1")}.`}
            </span>
          </p>
        </div>
        <Button disabled={none} reason="There are no birds, eggs or chicks free to sell." onClick={() => setOpen(true)}>
          <Banknote /> Sell now
        </Button>
      </section>
      {!none && <Fab label="Sell now" icon={<Banknote />} onClick={() => setOpen(true)} />}
      {open && (
        <SellNowFlow
          batches={batches}
          prices={prices}
          eggs={eggs}
          chicks={chicks}
          customers={customers}
          today={today}
          simulated={simulated}
          onClose={() => {
            setOpen(false);
            refreshWhenOnline(router);
          }}
          onDone={(message) => {
            setOpen(false);
            toast.success(message);
            refreshWhenOnline(router);
          }}
        />
      )}
    </>
  );
}
