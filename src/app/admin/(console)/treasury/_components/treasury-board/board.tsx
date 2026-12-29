"use client";

import * as React from "react";

import { FundBusinessSheet } from "../fund-business-sheet";
import { BankSheet, OwnMoneyCard, PinSheet, useOwnWithdrawal, WithdrawSheet } from "../own-withdrawal-panel";
import { ReconcilePanel } from "../reconcile-panel";
import { useConsole } from "../../../../_components/console-context";
import { done } from "@/components/kit/notify";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { formatMoney } from "@/lib/money";
import type { TreasuryView } from "@/lib/wallets/treasury";

import { Accounts } from "./accounts";
import { Balances } from "./balances";
import { FundingSheet } from "./funding-sheet";
import { type Open } from "./helpers";
import { Ledgers } from "./ledgers";
import { NeedsALook } from "./needs-a-look";
import { OpeningSheet } from "./opening-sheet";
import { TestMoneySheet } from "./test-money-sheet";
import { Waiting } from "./waiting";

export function Board({ view, reload }: { view: TreasuryView; reload: () => Promise<void> }) {
  const money = (m: number) => formatMoney(m, view.currency);
  const own = useOwnWithdrawal();
  const { can } = useConsole();
  const [open, setOpen] = React.useState<Open>(null);
  const close = () => setOpen(null);
  const both = async () => {
    await Promise.all([reload(), own.reload()]);
  };

  return (
    <>
      <Balances view={view} money={money} reload={reload} onReconcile={() => setOpen("reconcile")} />
      <NeedsALook view={view} money={money} onOpen={setOpen} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start">
        <OwnMoneyCard
          own={own.own}
          failure={own.failure}
          money={money}
          onWithdraw={() => setOpen("withdraw")}
          onPage={own.turn}
        />
        <Accounts view={view} own={own.own} money={money} onOpen={setOpen} />
      </div>
      {can("wallet.fund") && (
        <Panel
          label="Fund a business"
          title="Fund a business's wallet"
          description="Give a business money from Fowlex's own: it lands in its wallet, to spend or withdraw. The platform wallet doesn't change."
          actions={
            <Button variant="secondary" onClick={() => setOpen("fund")}>
              Fund a wallet
            </Button>
          }
        >
          <p className="text-sm text-fg-muted">
            Up to{" "}
            <span className="num font-semibold text-fg">
              {money(Math.max(0, own.own ? own.own.oursKobo - own.own.setAsideKobo : view.oursKobo))}
            </span>{" "}
            can be given now: Fowlex&apos;s own, less what&apos;s on its way out. Each needs a reason and the
            business&apos;s name typed.
          </p>
        </Panel>
      )}
      <Ledgers view={view} money={money} />
      <FundBusinessSheet
        open={open === "fund"}
        roomKobo={own.own ? own.own.oursKobo - own.own.setAsideKobo : view.oursKobo}
        onClose={close}
        onDone={async ({ amountKobo, business }) => {
          done(`${money(amountKobo)} added to ${business.name}'s wallet.`);
          await both();
        }}
      />

      {own.own && (
        <>
          <WithdrawSheet open={open === "withdraw"} own={own.own} money={money} onClose={close} onDone={both} />
          <BankSheet open={open === "bank"} own={own.own} onClose={close} onDone={own.reload} />
          <PinSheet open={open === "pin"} set={own.own.pinSet} onClose={close} onDone={own.reload} />
        </>
      )}
      <FundingSheet open={open === "funding"} view={view} onClose={close} onDone={reload} />
      <OpeningSheet open={open === "opening"} onClose={close} onDone={both} />
      <TestMoneySheet open={open === "test"} onClose={close} onDone={reload} />
      <Sheet
        open={open === "waiting"}
        onClose={close}
        title="Waiting for Paystack"
        subtitle="Payments, top-ups and transfers Paystack hasn't confirmed yet, oldest first. Check asks Paystack and settles each to match."
      >
        <Waiting view={view} money={money} onChecked={reload} />
      </Sheet>
      <Sheet
        open={open === "reconcile"}
        onClose={close}
        title="Reconcile"
        subtitle="Paystack's ledger against the platform wallet, row by row. Each difference is put right with a reason."
      >
        <ReconcilePanel view={view} money={money} onDone={reload} />
      </Sheet>
    </>
  );
}
