"use client";

import * as React from "react";
import { ArrowUpRight } from "lucide-react";

import { Field, FormAlert, PasswordInput } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { ServerPager } from "@/components/tables/server-pager";
import { pageIn, useAddress, useLoaded } from "@/components/tables/use-paged";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { OwnWithdrawalView } from "@/lib/wallets/own-withdrawal";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const digits = (v: string) => v.replace(/\D/g, "").slice(0, 6);

/**
 * Fowlex's own withdrawal state (/api/treasury/own), its withdrawals at the address's page
 * (`ownPage`), loaded again on `reload()`; `go` turns the page.
 */
export function useOwnWithdrawal() {
  const { params, go } = useAddress();
  const page = pageIn(params, "ownPage");
  const { data, failure, reload } = useLoaded<OwnWithdrawalView>(
    page > 1 ? `/api/treasury/own?page=${page}` : "/api/treasury/own",
  );
  const turn = React.useCallback((p: number) => go({ ownPage: p }), [go]);
  return { own: data ?? null, failure, reload, turn };
}

/** Where Fowlex's money goes, in a line. */
export const bankLine = (own: OwnWithdrawalView) =>
  own.bank ? `${own.bank.accountName}, ${own.bank.bankName} ${own.bank.accountNumber}` : null;

/**
 * Fowlex's own money on the Treasury overview (plan step 7.6): what's Fowlex's own (the platform
 * wallet less what businesses hold), what's already on its way out and what can go now, one
 * Withdraw (treasury.withdraw) opening its sheet, and the latest withdrawals.
 */
export function OwnMoneyCard({
  own,
  failure,
  money,
  onWithdraw,
  onPage,
}: {
  own: OwnWithdrawalView | null;
  failure: AuthError | null;
  money: (m: number) => string;
  onWithdraw: () => void;
  /** Turns the withdrawals' page. */
  onPage?: (page: number) => void;
}) {
  const blocked = !own?.bank
    ? "Set the company bank account first."
    : own.bankReadyAt
      ? `The bank account changed recently: withdrawals start ${when(own.bankReadyAt)}.`
      : !own.largestKobo
        ? "Nothing of Fowlex's own can go now."
        : undefined;
  return (
    <Panel
      label="Fowlex's own money"
      title="Fowlex's own money"
      description="The platform wallet less what businesses hold: the only money that can leave. Paystack's fee comes on top."
      actions={
        own?.can && (
          <Button onClick={onWithdraw} disabled={!!blocked} reason={blocked}>
            <ArrowUpRight aria-hidden /> Withdraw
          </Button>
        )
      }
    >
      {failure ? (
        <FormAlert title={failure.message} />
      ) : !own ? (
        <p className="text-sm text-fg-muted">Loading…</p>
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1">
              <dt className="text-xs font-semibold text-fg-muted">Fowlex&apos;s own</dt>
              <dd className={`num text-2xl font-bold ${own.oursKobo < 0 ? "text-danger-fg" : "text-fg-heading"}`}>
                {money(own.oursKobo)}
              </dd>
              {own.oursKobo < 0 && <dd className="text-xs text-danger-fg">A loss, shown as it is.</dd>}
            </div>
            <div>
              <dt className="text-xs font-semibold text-fg-muted">On its way out</dt>
              <dd className="num text-lg font-bold text-fg-heading">{money(own.setAsideKobo)}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-fg-muted">Can go now</dt>
              <dd className="num text-lg font-bold text-fg-heading">{money(own.largestKobo)}</dd>
            </div>
          </dl>
          <p className="text-sm text-fg-muted">
            {bankLine(own) ? `Goes to ${bankLine(own)}.` : "No company bank account yet."}
          </p>
          {own.withdrawals.rows.length > 0 && (
            <ul aria-label="Fowlex's withdrawals" className="divide-y divide-line border-t border-line text-sm">
              {own.withdrawals.rows.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0 text-fg">
                    {when(w.createdAt)} · {w.byName}: {w.reason}
                    {w.failure ? ` · ${w.failure}` : ""}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="num font-semibold">{money(w.amountKobo)}</span>
                    <Badge
                      tone={
                        w.status === "success"
                          ? "success"
                          : w.status === "failed" || w.status === "reversed"
                            ? "danger"
                            : "info"
                      }
                    >
                      {w.status}
                    </Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {onPage && (
            <ServerPager
              page={own.withdrawals.page}
              size={own.withdrawals.size}
              total={own.withdrawals.total}
              onPage={onPage}
            />
          )}
        </div>
      )}
    </Panel>
  );
}

const post = (path: string, body: Record<string, unknown>) => authRequest(path, "POST", body);

/** Withdraw: the amount, the staff member's PIN and an authenticator code; why, in the audit log. */
export function WithdrawSheet({
  open,
  own,
  money,
  onClose,
  onDone,
}: {
  open: boolean;
  own: OwnWithdrawalView;
  money: (m: number) => string;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [amount, setAmount] = React.useState<number | null>(null);
  const [pin, setPin] = React.useState("");
  const [code, setCode] = React.useState("");
  const key = React.useRef(newKey());
  const ready = !!amount && pin.length === 6 && code.length === 6;
  return (
    <ConfirmSheet
      open={open}
      onClose={onClose}
      title="Withdraw Fowlex's money"
      consequences={[
        `It goes to ${bankLine(own) ?? "the company bank account"}.`,
        `At most ${money(own.largestKobo)} can go now. Paystack's transfer fee comes on top.`,
        "Businesses' money never leaves: only Fowlex's own.",
      ]}
      confirmLabel="Withdraw"
      ready={ready}
      notReadyReason="Enter the amount, your PIN and an authenticator code."
      onConfirm={async (reason) => {
        await post("/api/treasury/own", { amountKobo: amount, pin, code, reason, key: key.current });
        key.current = newKey();
        setAmount(null);
        setPin("");
        setCode("");
        await onDone();
      }}
    >
      <Field id="own-amount" label="Amount" hint={`At most ${money(own.largestKobo)} now.`}>
        {(a11y) => <MoneyInput {...a11y} value={amount} onChange={setAmount} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="own-pin" label="Your withdrawal PIN">
          {(a11y) => (
            <Input
              {...a11y}
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(digits(e.target.value))}
            />
          )}
        </Field>
        <Field id="own-code" label="Authenticator code">
          {(a11y) => (
            <Input
              {...a11y}
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(digits(e.target.value))}
            />
          )}
        </Field>
      </div>
    </ConfirmSheet>
  );
}

/** The company bank account: bank code and account number, an authenticator code, and why. */
export function BankSheet({
  open,
  own,
  onClose,
  onDone,
}: {
  open: boolean;
  own: OwnWithdrawalView;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const empty = { bankCode: "", accountNumber: "", code: "" };
  const [v, setV] = React.useState(empty);
  return (
    <ConfirmSheet
      open={open}
      onClose={onClose}
      title={own.bank ? "Change the company bank account" : "Set the company bank account"}
      consequences={[
        own.bank ? `It replaces ${bankLine(own)}.` : "Fowlex's own withdrawals go to it.",
        "Paystack checks the account name. Withdrawals to a changed account start 48 hours later.",
      ]}
      confirmLabel="Save the account"
      ready={!!v.bankCode && v.accountNumber.length >= 10 && v.code.length === 6}
      notReadyReason="Enter the bank code, the account number and an authenticator code."
      onConfirm={async (reason) => {
        await post("/api/treasury/own/bank", { ...v, reason });
        setV(empty);
        await onDone();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="own-bank-code" label="Bank code">
          {(a11y) => (
            <Input
              {...a11y}
              inputMode="numeric"
              value={v.bankCode}
              onChange={(e) => setV({ ...v, bankCode: e.target.value.trim() })}
            />
          )}
        </Field>
        <Field id="own-bank-number" label="Account number">
          {(a11y) => (
            <Input
              {...a11y}
              inputMode="numeric"
              value={v.accountNumber}
              onChange={(e) => setV({ ...v, accountNumber: e.target.value.replace(/\D/g, "").slice(0, 10) })}
            />
          )}
        </Field>
      </div>
      <Field id="own-bank-totp" label="Authenticator code">
        {(a11y) => (
          <Input
            {...a11y}
            inputMode="numeric"
            value={v.code}
            onChange={(e) => setV({ ...v, code: digits(e.target.value) })}
          />
        )}
      </Field>
    </ConfirmSheet>
  );
}

/** The staff member's own withdrawal PIN: the new PIN, their password and an authenticator code. */
export function PinSheet({
  open,
  set,
  onClose,
  onDone,
}: {
  open: boolean;
  set: boolean;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const empty = { pin: "", password: "", code: "" };
  const [v, setV] = React.useState(empty);
  return (
    <ConfirmSheet
      open={open}
      onClose={onClose}
      title={set ? "Reset your withdrawal PIN" : "Set your withdrawal PIN"}
      consequences={[
        "Yours alone: each withdrawal of Fowlex's money asks for it.",
        set ? "Six digits. The old PIN stops working at once." : "Six digits, with no easy pattern.",
      ]}
      confirmLabel="Save the PIN"
      reason={false}
      ready={v.pin.length === 6 && !!v.password && v.code.length === 6}
      notReadyReason="Enter the PIN, your password and an authenticator code."
      onConfirm={async () => {
        await post("/api/treasury/own/pin", v);
        setV(empty);
        await onDone();
      }}
    >
      <Field id="own-new-pin" label="New PIN">
        {(a11y) => (
          <Input
            {...a11y}
            type="password"
            inputMode="numeric"
            value={v.pin}
            onChange={(e) => setV({ ...v, pin: digits(e.target.value) })}
          />
        )}
      </Field>
      <Field id="own-password" label="Your password">
        {(a11y) => (
          <PasswordInput {...a11y} value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} />
        )}
      </Field>
      <Field id="own-pin-totp" label="Authenticator code">
        {(a11y) => (
          <Input
            {...a11y}
            inputMode="numeric"
            value={v.code}
            onChange={(e) => setV({ ...v, code: digits(e.target.value) })}
          />
        )}
      </Field>
    </ConfirmSheet>
  );
}
