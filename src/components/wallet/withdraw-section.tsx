"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, KeyRound, Landmark, ShieldCheck } from "lucide-react";

import { CodeField, PasswordField, PinField } from "./proof-fields";
import { Field, FormAlert } from "@/components/auth";
import { BankAccountField } from "@/components/bank-account-field";
import { Panel } from "@/components/kit";
import { ChargeSummary } from "@/components/payments/charge-summary";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { HelpLink } from "@/components/help/help-link";
import { Sheet } from "@/components/ui/sheet";
import { ListPager } from "@/components/tables/list-params";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { formatMoney } from "@/lib/money";
import type { Charges } from "@/lib/money/charges";
import type { BankAccount } from "@/lib/suppliers/rules";
import { useAction } from "@/lib/use-action";
import type { WithdrawalView, WithdrawPanel } from "@/lib/wallets/withdrawals";
import { WHY } from "@/lib/offline/online-only";

const STATUS: Record<WithdrawalView["status"], { label: string; tone: BadgeTone }> = {
  approval: { label: "Waiting for an owner", tone: "warning" },
  review: { label: "Fowlex is checking", tone: "info" },
  pending: { label: "On its way", tone: "info" },
  otp: { label: "On its way", tone: "info" },
  success: { label: "Sent", tone: "success" },
  failed: { label: "Didn't go", tone: "danger" },
  reversed: { label: "Came back", tone: "danger" },
  rejected: { label: "Stopped", tone: "neutral" },
  expired: { label: "Not approved in time", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** A fresh idempotency key for one withdrawal request: the same key twice is the same withdrawal. */
const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** The address's key for the page of withdrawals shown. */
const PAGE_PARAM = "withdrawals";

type Open = null | "withdraw" | "bank" | "pin" | "settings" | { approve: WithdrawalView };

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

type SheetProps = { onClose: () => void; onDone: () => void | Promise<void> };

/** How much, the charges on it, then the PIN and a code: one key for the request, so a second tap sends nothing more. */
export function WithdrawSheet({ panel, onClose, onDone }: SheetProps & { panel: WithdrawPanel }) {
  const [amount, setAmount] = React.useState<number | null>(null);
  const [charges, setCharges] = React.useState<{ charges: Charges; enough: boolean } | null>(null);
  const [pin, setPin] = React.useState("");
  const [code, setCode] = React.useState("");
  const [result, setResult] = React.useState<WithdrawalView | null>(null);
  const key = React.useRef(newKey());
  const action = useAction();
  const money = (m: number) => formatMoney(m, panel.currency);

  React.useEffect(() => {
    if (!amount) return;
    let live = true;
    const timer = setTimeout(() => {
      apiRequest<{ charges: Charges; enough: boolean }>(
        `/api/wallet/withdrawals/preview?amountKobo=${amount}`,
        "GET",
      ).then(
        (p) => live && setCharges(p),
        () => live && setCharges(null),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [amount]);

  const submit = () =>
    void action.run(
      () =>
        apiRequest<WithdrawalView>("/api/wallet/withdrawals", "POST", {
          amountKobo: amount,
          pin,
          code,
          key: key.current,
        }),
      { onSuccess: (w) => setResult(w) },
    );

  if (result)
    return (
      <Sheet
        open
        onClose={() => void onDone()}
        title="Withdrawal asked for"
        footer={
          <Button changes={false} size="lg" fullWidth onClick={() => void onDone()}>
            Done
          </Button>
        }
      >
        <div className="space-y-3 text-sm text-fg">
          <p>
            <span className="num font-semibold">{money(result.amountKobo)}</span> to {result.bank.accountName}{" "}
            {result.bank.accountNumber}: <Badge tone={STATUS[result.status].tone}>{STATUS[result.status].label}</Badge>
          </p>
          <p className="text-fg-muted">
            {result.status === "approval"
              ? "Another owner approves it within 24 hours. The money is set aside until then."
              : result.status === "review"
                ? "Fowlex checks it first, usually within a working day. The money is set aside until then."
                : result.status === "failed"
                  ? `It didn't go: ${result.failure} The money is back in the wallet.`
                  : "Every owner gets an email about it."}
          </p>
        </div>
      </Sheet>
    );

  const tooSmall = amount !== null && amount < panel.rules.minMinor;
  return (
    <Sheet
      open
      onClose={() => !action.busy && onClose()}
      title="Withdraw"
      help={<HelpLink screen="sheet:withdraw" />}
      subtitle={
        panel.bank ? `To ${panel.bank.accountName}, ${panel.bank.bankName} ${panel.bank.accountNumber}` : undefined
      }
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          <Button
            changes={false}
            size="lg"
            fullWidth
            loading={action.busy}
            disabled={!amount || tooSmall || pin.length !== 6 || code.length !== 6 || charges?.enough === false}
            reason={
              !amount
                ? "Enter how much."
                : tooSmall
                  ? `At least ${money(panel.rules.minMinor)}.`
                  : charges?.enough === false
                    ? "There isn't enough in the wallet."
                    : "Enter your PIN and the code from your email."
            }
            onClick={submit}
          >
            Withdraw {amount ? money(amount) : ""}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <Field
          id="withdraw-amount"
          label="Amount"
          error={action.fieldError("amountKobo")}
          hint={`${money(panel.availableKobo)} can be withdrawn now. From ${money(panel.rules.minMinor)} to ${money(panel.rules.maxPerWithdrawalMinor)} at once.`}
        >
          {(a11y) => <MoneyInput {...a11y} value={amount} onChange={setAmount} placeholder="50,000.00" />}
        </Field>
        {amount && charges && <ChargeSummary charges={charges.charges} />}
        <PinField value={pin} onChange={setPin} action={action} />
        <CodeField purpose="withdraw" value={code} onChange={setCode} action={action} />
      </div>
    </Sheet>
  );
}

/**
 * Adding or changing the bank account: checked with the bank, then the password and a code. The
 * first one can be added while the business only reads (so it can withdraw); a change can't.
 */
export function BankSheet({ first = false, onClose, onDone }: SheetProps & { first?: boolean }) {
  const [bank, setBank] = React.useState<BankAccount | null>(null);
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
  const action = useAction();
  return (
    <Sheet
      open
      onClose={() => !action.busy && onClose()}
      title="Bank account for withdrawals"
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          <Button
            changes={!first}
            size="lg"
            fullWidth
            loading={action.busy}
            disabled={!bank || !password || code.length !== 6}
            reason="Check the account, then enter your password and the code."
            onClick={() =>
              void action.run(
                () =>
                  apiRequest("/api/wallet/bank", "POST", {
                    bankCode: bank!.bankCode,
                    accountNumber: bank!.accountNumber,
                    password,
                    code,
                  }),
                { success: "Saved. Every owner was told.", onSuccess: onDone },
              )
            }
          >
            Save the account
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <p className="text-sm text-fg-muted">
          For safety, nothing can be withdrawn for 48 hours after the account changes, and every owner gets an email.
        </p>
        <BankAccountField
          value={bank}
          onChange={setBank}
          error={action.fieldError("accountNumber") ?? action.fieldError("bankCode")}
        />
        <PasswordField value={password} onChange={setPassword} action={action} />
        <CodeField purpose="bank" value={code} onChange={setCode} action={action} />
      </div>
    </Sheet>
  );
}

/** Setting or resetting the person's six-digit withdrawal PIN. */
export function PinSheet({ reset, onClose, onDone }: SheetProps & { reset: boolean }) {
  const [pin, setPin] = React.useState("");
  const [again, setAgain] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
  const action = useAction();
  const mismatch = again.length === 6 && again !== pin;
  return (
    <Sheet
      open
      onClose={() => !action.busy && onClose()}
      title={reset ? "Reset your withdrawal PIN" : "Set your withdrawal PIN"}
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          <Button
            changes={false}
            size="lg"
            fullWidth
            loading={action.busy}
            disabled={pin.length !== 6 || again !== pin || !password || code.length !== 6}
            reason="Enter the PIN twice, your password and the code."
            onClick={() =>
              void action.run(() => apiRequest("/api/wallet/pin", "POST", { pin, password, code }), {
                success: "PIN saved.",
                onSuccess: onDone,
              })
            }
          >
            Save the PIN
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <PinField
          id="new-pin"
          label="New PIN"
          value={pin}
          onChange={setPin}
          action={action}
          hint="Six digits, not a pattern like 123456. Only you know it."
        />
        <Field id="pin-again" label="The PIN again" error={mismatch ? "The two PINs don't match." : undefined}>
          {(a11y) => (
            <Input
              {...a11y}
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={again}
              onChange={(e) => setAgain(e.target.value.replace(/[^\d]/g, "").slice(0, 6))}
            />
          )}
        </Field>
        <PasswordField value={password} onChange={setPassword} action={action} />
        <CodeField purpose="pin" value={code} onChange={setCode} action={action} />
      </div>
    </Sheet>
  );
}

/** Who may withdraw, and above what another owner approves. */
export function SettingsSheet({ panel, onClose, onDone }: SheetProps & { panel: WithdrawPanel }) {
  const [finance, setFinance] = React.useState(panel.financeMayWithdraw);
  const [above, setAbove] = React.useState<number | null>(panel.approvalAboveKobo);
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
  const action = useAction();
  return (
    <Sheet
      open
      onClose={() => !action.busy && onClose()}
      title="Who may withdraw"
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          <Button
            size="lg"
            fullWidth
            loading={action.busy}
            disabled={!password || code.length !== 6}
            reason="Enter your password and the code."
            onClick={() =>
              void action.run(
                () =>
                  apiRequest("/api/wallet/security", "PATCH", {
                    financeMayWithdraw: finance,
                    approvalAboveKobo: above,
                    password,
                    code,
                  }),
                { success: "Saved.", onSuccess: onDone },
              )
            }
          >
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-fg">Finance may withdraw</p>
            <p className="text-xs text-fg-muted">With their own PIN and code, like an owner.</p>
          </div>
          <ToggleSwitch checked={finance} onChange={setFinance} ariaLabel="Finance may withdraw" />
        </div>
        <Field
          id="approval-above"
          label="Another owner approves above"
          error={action.fieldError("approvalAboveKobo")}
          hint="Leave empty for no second owner."
        >
          {(a11y) => <MoneyInput {...a11y} value={above} onChange={setAbove} placeholder="500,000.00" />}
        </Field>
        <PasswordField value={password} onChange={setPassword} action={action} />
        <CodeField purpose="settings" value={code} onChange={setCode} action={action} />
      </div>
    </Sheet>
  );
}

/** Another owner looks at a withdrawal waiting for them, and approves (PIN and code) or declines it. */
export function ApproveSheet({ withdrawal: w, onClose, onDone }: SheetProps & { withdrawal: WithdrawalView }) {
  const [pin, setPin] = React.useState("");
  const [code, setCode] = React.useState("");
  const action = useAction();
  const money = (m: number) => formatMoney(m, w.currency);
  return (
    <Sheet
      open
      onClose={() => !action.busy && onClose()}
      title={`Approve ${money(w.amountKobo)}?`}
      subtitle={`${w.requestedBy.name} asked to withdraw it to ${w.bank.accountName} ${w.bank.accountNumber}.`}
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          <Button
            changes={false}
            size="lg"
            fullWidth
            loading={action.isPending("approve")}
            disabled={pin.length !== 6 || code.length !== 6}
            reason="Enter your PIN and the code."
            onClick={() =>
              void action.run(
                () => apiRequest(`/api/wallet/withdrawals/${w.id}`, "POST", { decision: "approve", pin, code }),
                { key: "approve", success: "Approved.", onSuccess: onDone },
              )
            }
          >
            Approve
          </Button>
          <Button
            changes={false}
            size="lg"
            variant="secondary"
            fullWidth
            loading={action.isPending("decline")}
            onClick={() =>
              void action.run(() => apiRequest(`/api/wallet/withdrawals/${w.id}`, "POST", { decision: "decline" }), {
                key: "decline",
                success: "Declined: the money is back in the wallet.",
                onSuccess: onDone,
              })
            }
          >
            Decline
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <p className="text-sm text-fg-muted">
          Approve only if you know about it. Declining puts the money back in the wallet.
        </p>
        <PinField value={pin} onChange={setPin} action={action} />
        <CodeField purpose="approve" value={code} onChange={setCode} action={action} />
      </div>
    </Sheet>
  );
}
