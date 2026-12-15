"use client";

import * as React from "react";

import { Field, FormAlert, PasswordInput } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { formatMoney } from "@/lib/money";
import type { OwnWithdrawalView } from "@/lib/wallets/own-withdrawal";

type Problem = { message: string; field?: string };

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const digits = (v: string) => v.replace(/\D/g, "").slice(0, 6);

/**
 * Fowlex's own withdrawal on the Treasury page (treasury.withdraw): what's Fowlex's own and the
 * most that can go, the company bank account (an authenticator code and a reason to change it, then
 * 48 hours), the staff member's withdrawal PIN, and Withdraw (PIN, authenticator code, reason).
 */
export function OwnWithdrawalPanel() {
  const [view, setView] = React.useState<OwnWithdrawalView | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const load = React.useCallback(async () => {
    try {
      setView(await authRequest<OwnWithdrawalView>("/api/treasury/own", "GET"));
    } catch (e) {
      setFailure(e as AuthError);
    }
  }, []);
  React.useEffect(() => {
    let live = true;
    authRequest<OwnWithdrawalView>("/api/treasury/own", "GET").then(
      (v) => live && setView(v),
      (e) => live && setFailure(e as AuthError),
    );
    return () => {
      live = false;
    };
  }, []);
  if (!view) return failure ? <FormAlert title={failure.message} /> : null;
  const money = (m: number) => formatMoney(m, view.currency);
  return (
    <Panel
      label="Fowlex's own withdrawal"
      title="Fowlex's own withdrawal"
      description="Only Fowlex's own money leaves: the platform wallet less what businesses hold. Paystack's fee comes on top."
    >
      <div className="space-y-5 px-5 py-4">
        <dl className="grid gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs font-semibold text-fg-muted">Fowlex&apos;s own</dt>
            <dd className="num text-xl font-bold text-fg-heading">{money(view.oursKobo)}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-fg-muted">Already on its way out</dt>
            <dd className="num text-xl font-bold text-fg-heading">{money(view.setAsideKobo)}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-fg-muted">Can go now</dt>
            <dd className="num text-xl font-bold text-fg-heading">{money(view.largestKobo)}</dd>
          </div>
        </dl>
        <p className="text-sm text-fg">
          {view.bank
            ? `To ${view.bank.accountName}, ${view.bank.bankName} ${view.bank.accountNumber} (set by ${view.bank.setByName}).`
            : "No company bank account yet."}
          {view.bankReadyAt && ` It changed recently: withdrawals start ${when(view.bankReadyAt)}.`}
        </p>
        {view.can && (
          <>
            <Withdraw view={view} money={money} onDone={load} />
            <div className="grid gap-6 lg:grid-cols-2">
              <Bank onDone={load} />
              <Pin set={view.pinSet} onDone={load} />
            </div>
          </>
        )}
        {view.withdrawals.length > 0 && (
          <ul aria-label="Fowlex's withdrawals" className="divide-y divide-line text-sm">
            {view.withdrawals.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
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
      </div>
    </Panel>
  );
}

function useSubmit(onDone: () => Promise<void>) {
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<Problem | null>(null);
  const submit = async (path: string, body: Record<string, unknown>, after?: () => void) => {
    setBusy(true);
    setProblem(null);
    try {
      await authRequest(path, "POST", body);
      after?.();
      await onDone();
    } catch (e) {
      setProblem(asProblem(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, submit, error: (f: string) => (problem?.field === f ? problem.message : null) };
}

function Withdraw({
  view,
  money,
  onDone,
}: {
  view: OwnWithdrawalView;
  money: (m: number) => string;
  onDone: () => Promise<void>;
}) {
  const [amount, setAmount] = React.useState<number | null>(null);
  const [pin, setPin] = React.useState("");
  const [code, setCode] = React.useState("");
  const [reason, setReason] = React.useState("");
  const key = React.useRef(newKey());
  const s = useSubmit(onDone);
  return (
    <form
      noValidate
      aria-label="Withdraw Fowlex's money"
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        void s.submit("/api/treasury/own", { amountKobo: amount, pin, code, reason, key: key.current }, () => {
          key.current = newKey();
          setAmount(null);
          setPin("");
          setCode("");
          setReason("");
        });
      }}
    >
      <Field
        id="own-amount"
        label="Amount"
        error={s.error("amountKobo")}
        hint={`At most ${money(view.largestKobo)} now.`}
      >
        {(a11y) => <MoneyInput {...a11y} value={amount} onChange={setAmount} />}
      </Field>
      <Field id="own-reason" label="Why" error={s.error("reason")}>
        {(a11y) => <Input {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
      <Field id="own-pin" label="Your withdrawal PIN" error={s.error("pin")}>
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
      <Field id="own-code" label="Authenticator code" error={s.error("code")}>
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
      {s.problem && !["amountKobo", "reason", "pin", "code"].includes(s.problem.field ?? "") && (
        <div className="sm:col-span-2">
          <FormAlert title={s.problem.message} />
        </div>
      )}
      <div>
        <Button type="submit" loading={s.busy} disabled={!amount || !view.bank || !!view.bankReadyAt}>
          Withdraw
        </Button>
      </div>
    </form>
  );
}

function Bank({ onDone }: { onDone: () => Promise<void> }) {
  const [v, setV] = React.useState({ bankCode: "", accountNumber: "", code: "", reason: "" });
  const s = useSubmit(onDone);
  return (
    <form
      noValidate
      aria-label="Company bank account"
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void s.submit("/api/treasury/own/bank", v, () =>
          setV({ bankCode: "", accountNumber: "", code: "", reason: "" }),
        );
      }}
    >
      <p className="text-sm font-semibold text-fg">Company bank account</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="own-bank-code" label="Bank code" error={s.error("bankCode")}>
          {(a11y) => (
            <Input
              {...a11y}
              inputMode="numeric"
              value={v.bankCode}
              onChange={(e) => setV({ ...v, bankCode: e.target.value.trim() })}
            />
          )}
        </Field>
        <Field id="own-bank-number" label="Account number" error={s.error("accountNumber")}>
          {(a11y) => (
            <Input
              {...a11y}
              inputMode="numeric"
              value={v.accountNumber}
              onChange={(e) => setV({ ...v, accountNumber: e.target.value })}
            />
          )}
        </Field>
        <Field id="own-bank-reason" label="Why" error={s.error("reason")}>
          {(a11y) => <Input {...a11y} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />}
        </Field>
        <Field id="own-bank-totp" label="Authenticator code" error={s.error("code")}>
          {(a11y) => (
            <Input
              {...a11y}
              inputMode="numeric"
              value={v.code}
              onChange={(e) => setV({ ...v, code: digits(e.target.value) })}
            />
          )}
        </Field>
      </div>
      {s.problem && !["bankCode", "accountNumber", "reason", "code"].includes(s.problem.field ?? "") && (
        <FormAlert title={s.problem.message} />
      )}
      <Button type="submit" variant="secondary" loading={s.busy}>
        Save the account
      </Button>
    </form>
  );
}

function Pin({ set, onDone }: { set: boolean; onDone: () => Promise<void> }) {
  const [v, setV] = React.useState({ pin: "", password: "", code: "" });
  const s = useSubmit(onDone);
  return (
    <form
      noValidate
      aria-label="Withdrawal PIN"
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void s.submit("/api/treasury/own/pin", v, () => setV({ pin: "", password: "", code: "" }));
      }}
    >
      <p className="text-sm font-semibold text-fg">{set ? "Reset your withdrawal PIN" : "Set your withdrawal PIN"}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id="own-new-pin" label="New PIN" error={s.error("pin")}>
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
        <Field id="own-password" label="Your password" error={s.error("password")}>
          {(a11y) => (
            <PasswordInput {...a11y} value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} />
          )}
        </Field>
        <Field id="own-pin-totp" label="Authenticator code" error={s.error("code")}>
          {(a11y) => (
            <Input
              {...a11y}
              inputMode="numeric"
              value={v.code}
              onChange={(e) => setV({ ...v, code: digits(e.target.value) })}
            />
          )}
        </Field>
      </div>
      {s.problem && !["pin", "password", "code"].includes(s.problem.field ?? "") && (
        <FormAlert title={s.problem.message} />
      )}
      <Button type="submit" variant="secondary" loading={s.busy}>
        Save the PIN
      </Button>
    </form>
  );
}
