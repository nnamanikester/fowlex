"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, KeyRound, Landmark, ShieldCheck } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ListPager } from "@/components/tables/list-params";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { formatMoney } from "@/lib/money";
import type { WithdrawPanel } from "@/lib/wallets/withdrawals";

import { ApproveSheet } from "./approve-sheet";
import { BankSheet } from "./bank-sheet";
import { type Open, PAGE_PARAM, STATUS, when } from "./helpers";
import { PinSheet } from "./pin-sheet";
import { SettingsSheet } from "./settings-sheet";
import { WithdrawSheet } from "./withdraw-sheet";
import { WHY } from "@/lib/offline/online-only";

/**
 * Taking money out of the wallet (the wallet page): the business's one bank account for withdrawals,
 * the person's PIN, Withdraw, withdrawals waiting for another owner, and the latest withdrawals.
 * Owners also change the account and who may withdraw. Everything that moves money asks for the
 * PIN and a code from the person's email.
 */
export function WithdrawSection({ onMoved }: { onMoved?: () => void }) {
  // The page of withdrawals shown is kept in the address (`?withdrawals=`).
  const page = Math.max(1, Math.floor(Number(useSearchParams().get(PAGE_PARAM))) || 1);
  const url = page > 1 ? `/api/wallet/withdrawals?page=${page}` : "/api/wallet/withdrawals";
  const [panel, setPanel] = React.useState<WithdrawPanel | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [open, setOpen] = React.useState<Open>(null);
  const load = React.useCallback(async () => {
    try {
      setPanel(await apiRequest<WithdrawPanel>(url, "GET"));
      setFailure(null);
    } catch (e) {
      setFailure(e as AuthError);
    }
  }, [url]);
  React.useEffect(() => {
    let live = true;
    apiRequest<WithdrawPanel>(url, "GET").then(
      (p) => live && setPanel(p),
      (e) => live && setFailure(e as AuthError),
    );
    return () => {
      live = false;
    };
  }, [url]);
  const done = async () => {
    setOpen(null);
    await load();
    onMoved?.();
  };

  if (!panel)
    return (
      <Panel label="Withdraw" title="Withdraw">
        <div className="px-5 py-4 text-sm text-fg-muted">
          {failure ? <FormAlert title={failure.message} /> : "Loading…"}
        </div>
      </Panel>
    );
  const money = (m: number) => formatMoney(m, panel.currency);
  const waiting = panel.waiting;
  const blocked =
    panel.frozen ??
    (!panel.bank
      ? "Add the business's bank account first: withdrawals only go there."
      : panel.bankReadyAt
        ? `The bank account changed recently. For safety, withdrawals start ${when(panel.bankReadyAt)}.`
        : !panel.pin.set
          ? "Set your withdrawal PIN first."
          : null);

  return (
    <>
      <Panel
        label="Withdraw"
        title="Withdraw"
        description="Money goes only to the business's own bank account, checked with the bank."
        actions={
          panel.can.withdraw && (
            <Button
              needsSignal={WHY.money}
              changes={false}
              size="sm"
              disabled={!!blocked}
              reason={blocked ?? undefined}
              onClick={() => setOpen("withdraw")}
            >
              <ArrowUpRight /> Withdraw
            </Button>
          )
        }
      >
        <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <p className="flex items-center gap-2 text-xs font-semibold text-fg-muted">
              <Landmark className="size-4" aria-hidden /> Bank account
            </p>
            {panel.bank ? (
              <p className="text-sm text-fg">
                <span className="font-semibold">{panel.bank.accountName}</span>
                <br />
                {panel.bank.bankName} <span className="num">{panel.bank.accountNumber}</span>
              </p>
            ) : (
              <p className="text-sm text-fg-muted">Not added yet.</p>
            )}
            {panel.can.manage && (
              <Button
                needsSignal={WHY.money}
                changes={!!panel.bank}
                size="sm"
                variant="secondary"
                onClick={() => setOpen("bank")}
              >
                {panel.bank ? "Change the account" : "Add the account"}
              </Button>
            )}
          </div>
          {panel.can.withdraw && (
            <div className="space-y-1.5">
              <p className="flex items-center gap-2 text-xs font-semibold text-fg-muted">
                <KeyRound className="size-4" aria-hidden /> Your withdrawal PIN
              </p>
              <p className="text-sm text-fg">
                {panel.pin.lockedUntil
                  ? `Locked until ${when(panel.pin.lockedUntil)} after wrong tries.`
                  : panel.pin.set
                    ? "Set. You enter it each time you withdraw."
                    : "Not set yet."}
              </p>
              <Button
                needsSignal={WHY.money}
                changes={false}
                size="sm"
                variant="secondary"
                onClick={() => setOpen("pin")}
              >
                {panel.pin.set ? "Reset the PIN" : "Set a PIN"}
              </Button>
            </div>
          )}
        </div>
        {blocked && panel.can.withdraw && (
          <p role="status" className="border-t border-line px-5 py-3 text-sm text-warning-fg">
            {blocked}
          </p>
        )}
        {panel.can.manage && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3 text-sm text-fg-muted">
            <p className="flex items-center gap-2">
              <ShieldCheck className="size-4 shrink-0" aria-hidden />
              {panel.approvalAboveKobo === null
                ? "One owner can withdraw any amount."
                : `Above ${money(panel.approvalAboveKobo)}, another owner approves.`}{" "}
              {panel.financeMayWithdraw ? "Finance may withdraw." : "Only owners withdraw."}
            </p>
            <Button needsSignal={WHY.money} changes size="sm" variant="ghost" onClick={() => setOpen("settings")}>
              Change
            </Button>
          </div>
        )}
      </Panel>

      {waiting.length > 0 && (
        <Panel
          label="Waiting for you"
          title="Waiting for you"
          description="Another owner asked to withdraw: approve or decline within 24 hours."
        >
          <ul className="divide-y divide-line">
            {waiting.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="space-y-1">
                  <p className="num font-semibold text-fg-heading">{money(w.amountKobo)}</p>
                  <p className="text-xs text-fg-muted">
                    {w.requestedBy.name} · to {w.bank.accountName} {w.bank.accountNumber} · until{" "}
                    {when(w.approval!.expiresAt)}
                  </p>
                </div>
                <Button needsSignal={WHY.money} changes={false} size="sm" onClick={() => setOpen({ approve: w })}>
                  Look and decide
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {panel.withdrawals.total > 0 && (
        <Panel label="Withdrawals" title="Withdrawals" description="Newest first." flush>
          <ul className="divide-y divide-line">
            {panel.withdrawals.rows.map((w) => (
              <li key={w.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0 space-y-1">
                  <p className="truncate text-sm text-fg">
                    {w.requestedBy.name} to {w.bank.accountName}
                  </p>
                  <p className="text-xs text-fg-muted">
                    {when(w.createdAt)}
                    {w.failure ? ` · ${w.failure}` : ""}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <span className="num text-sm font-semibold text-fg-heading">{money(w.amountKobo)}</span>
                  <Badge tone={STATUS[w.status].tone}>{STATUS[w.status].label}</Badge>
                </div>
              </li>
            ))}
          </ul>
          <div className="px-5 py-3 empty:hidden">
            <ListPager
              page={panel.withdrawals.page}
              size={panel.withdrawals.size}
              total={panel.withdrawals.total}
              param={PAGE_PARAM}
            />
          </div>
        </Panel>
      )}

      {open === "withdraw" && <WithdrawSheet panel={panel} onClose={() => setOpen(null)} onDone={done} />}
      {open === "bank" && <BankSheet first={!panel.bank} onClose={() => setOpen(null)} onDone={done} />}
      {open === "pin" && <PinSheet reset={panel.pin.set} onClose={() => setOpen(null)} onDone={done} />}
      {open === "settings" && <SettingsSheet panel={panel} onClose={() => setOpen(null)} onDone={done} />}
      {open && typeof open === "object" && (
        <ApproveSheet withdrawal={open.approve} onClose={() => setOpen(null)} onDone={done} />
      )}
    </>
  );
}
