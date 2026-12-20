"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink, Mail, RefreshCw, RotateCcw } from "lucide-react";

import { money, RISK, STATUS, when } from "./words";
import { FormAlert } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { CopyButton } from "@/components/kit/copy-button";
import { done } from "@/components/kit/notify";
import { DetailSkeleton } from "@/components/kit/skeletons";
import { Timeline } from "@/components/kit/timeline";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buttonClasses } from "@/components/ui/button-classes";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { DeskWithdrawal } from "@/lib/wallets/withdrawal-desk";
import { cn } from "@/lib/utils";

export type WithdrawalDetail = {
  withdrawal: DeskWithdrawal;
  wallet: { availableKobo: number; currency: string };
  paystack: { transferCode: string | null; sentAt: string | null; status: string; checkable: boolean };
  retry?: "send_again" | "fix_bank" | null;
  rules: { reviewAboveKobo: number; maxPerDayKobo: number };
  events: { at: string; title: string; detail: string; tone: "neutral" | "info" | "success" | "warning" | "danger" }[];
};

const PAYSTACK: Record<string, string> = {
  pending: "Sent; Paystack hasn't confirmed it yet",
  otp: "Waiting for Paystack's confirmation code",
  success: "Paystack confirmed it reached the bank",
  failed: "Paystack couldn't send it",
  reversed: "The bank sent it back",
};

/** One withdrawal beside the list: why it's flagged, where it goes, its story, and what to do. */
export function WithdrawalPanel({
  id,
  onClose,
  canReview,
  onChanged,
}: {
  id: string | null;
  onClose: () => void;
  canReview: boolean;
  onChanged: () => void;
}) {
  const [loaded, setLoaded] = React.useState<{ id: string; data: WithdrawalDetail } | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [acting, setActing] = React.useState<"approve" | "reject" | "retry" | "remind" | null>(null);
  const [checking, setChecking] = React.useState(false);
  const [turn, setTurn] = React.useState(0);

  React.useEffect(() => {
    if (!id) return;
    let live = true;
    authRequest<WithdrawalDetail>(`/api/withdrawals/${id}`, "GET")
      .then((data) => {
        if (!live) return;
        setLoaded({ id, data });
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [id, turn]);

  const data = loaded?.id === id ? loaded.data : null;
  const w = data?.withdrawal;
  const changed = () => {
    setTurn((t) => t + 1);
    onChanged();
  };

  const check = async () => {
    setChecking(true);
    try {
      const after = await authRequest<WithdrawalDetail>(`/api/withdrawals/${id}/check`, "POST");
      setLoaded({ id: id as string, data: after });
      done(`Paystack says: ${STATUS[after.withdrawal.status]?.label.toLowerCase() ?? after.withdrawal.status}`);
      onChanged();
    } catch (e) {
      setFailure(e as AuthError);
    } finally {
      setChecking(false);
    }
  };

  const footer =
    w && canReview ? (
      w.status === "review" ? (
        <div className="flex w-full flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => setActing("reject")}>
            Reject
          </Button>
          <Button onClick={() => setActing("approve")}>Approve and send {money(w.amountKobo, w.currency)}</Button>
        </div>
      ) : data?.retry === "send_again" ? (
        <div className="flex w-full justify-end">
          <Button onClick={() => setActing("retry")}>
            <RotateCcw aria-hidden /> Send again
          </Button>
        </div>
      ) : data?.retry === "fix_bank" ? (
        <div className="flex w-full justify-end">
          <Button variant="secondary" onClick={() => setActing("remind")}>
            <Mail aria-hidden /> Email the owners
          </Button>
        </div>
      ) : undefined
    ) : undefined;

  return (
    <Sheet
      open={!!id}
      onClose={onClose}
      title={w ? `${money(w.amountKobo, w.currency)} to ${w.businessName || "a business"}` : "Withdrawal"}
      subtitle={
        w ? (
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS[w.status]?.tone ?? "neutral"}>{STATUS[w.status]?.label ?? w.status}</Badge>
            <span>Asked for {when(w.createdAt)}</span>
          </span>
        ) : undefined
      }
      footer={footer}
    >
      {failure && <FormAlert title={failure.message} />}
      {!data || !w ? (
        !failure && <DetailSkeleton />
      ) : (
        <div className="space-y-6">
          {data.retry === "fix_bank" && (
            <section
              aria-label="The bank account needs fixing"
              className="rounded-xl border border-danger/30 bg-danger-subtle p-4 text-sm text-fg"
            >
              <p className="font-semibold text-fg-heading">The owners must fix their bank account first</p>
              <p className="mt-1">
                It failed because of the account itself: {w.failure} Sending it again to the same account would fail
                again, so it can&rsquo;t be sent again from here. The money is back in their wallet; once they fix the
                account on their wallet page, they can ask again.
              </p>
            </section>
          )}
          {(["review", "approval"].includes(w.status) || w.risk.signals.length > 0) && (
            <RiskBox w={w} deciding={["review", "approval"].includes(w.status)} />
          )}

          <section aria-label="Where it goes">
            <h3 className="mb-2 text-sm font-semibold text-fg-heading">Where it goes</h3>
            <dl className="divide-y divide-line rounded-xl border border-line text-sm">
              <Fact label="Business">
                <Link href={`/businesses/${w.businessId}`} className="font-semibold text-brand-fg hover:underline">
                  {w.businessName || "Open the business"}
                </Link>
                {w.frozen && <Badge tone="info">Frozen</Badge>}
              </Fact>
              <Fact label="Asked by">{w.requestedBy.name}</Fact>
              <Fact label="Bank account">
                <span>
                  {w.bank.bankName} <span className="num">{w.bank.accountNumber}</span>
                  <span className="block text-xs text-fg-muted">{w.bank.accountName}</span>
                </span>
              </Fact>
              <Fact label="Amount">
                <span className="num">{money(w.amountKobo, w.currency)}</span>
              </Fact>
              <Fact label="Charges">
                <span className="num text-fg-muted">
                  Paystack {money(w.charges.paystackFee, w.currency)} · Fowlex{" "}
                  {money(w.charges.fowlexCharge, w.currency)}
                </span>
              </Fact>
              <Fact label="Out of the wallet">
                <span className="num font-semibold">{money(w.charges.total, w.currency)}</span>
              </Fact>
              <Fact
                label={
                  ["review", "approval", "pending", "otp"].includes(w.status)
                    ? "Left in the wallet besides this"
                    : "In the wallet now"
                }
              >
                <span className="num">{money(data.wallet.availableKobo, data.wallet.currency)}</span>
              </Fact>
              <Fact label="Reference">
                <span className="num min-w-0 truncate text-xs">{w.reference}</span>
                <CopyButton value={w.reference} label="Copy the reference" />
              </Fact>
            </dl>
          </section>

          {(data.paystack.sentAt || ["failed", "reversed", "success"].includes(w.status)) && (
            <section aria-label="Paystack">
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-fg-heading">Paystack</h3>
                {canReview && data.paystack.checkable && (
                  <Button size="sm" variant="secondary" loading={checking} onClick={() => void check()}>
                    <RefreshCw aria-hidden /> Ask Paystack now
                  </Button>
                )}
              </div>
              <dl className="divide-y divide-line rounded-xl border border-line text-sm">
                <Fact label="Transfer">{PAYSTACK[w.status] ?? "Not sent"}</Fact>
                {data.paystack.transferCode && (
                  <Fact label="Transfer code">
                    <span className="num text-xs">{data.paystack.transferCode}</span>
                    <CopyButton value={data.paystack.transferCode} label="Copy the transfer code" />
                  </Fact>
                )}
                {w.failure && <Fact label="What went wrong">{w.failure}</Fact>}
                {w.retriedAs && (
                  <Fact label="Sent again">
                    <Link href={`/withdrawals?view=all&open=${w.retriedAs}`} className="text-brand-fg hover:underline">
                      Open the retry
                    </Link>
                  </Fact>
                )}
                {w.retryOf && (
                  <Fact label="Retry of">
                    <Link href={`/withdrawals?view=all&open=${w.retryOf}`} className="text-brand-fg hover:underline">
                      Open the failed one
                    </Link>
                  </Fact>
                )}
              </dl>
            </section>
          )}

          <section aria-label="What happened">
            <h3 className="mb-2 text-sm font-semibold text-fg-heading">What happened</h3>
            <Timeline
              events={data.events.map((e, i) => ({
                id: String(i),
                at: e.at,
                title: e.title,
                detail: e.detail || undefined,
                tone: e.tone,
              }))}
            />
          </section>

          <Link
            href={`/businesses/${w.businessId}?tab=wallet`}
            className={cn(buttonClasses({ variant: "ghost", size: "sm" }), "w-fit")}
          >
            The business&rsquo;s wallet <ExternalLink aria-hidden />
          </Link>
        </div>
      )}

      {w && (
        <ConfirmSheet
          open={acting === "approve"}
          onClose={() => setActing(null)}
          title={`Approve ${money(w.amountKobo, w.currency)}`}
          subtitle={`${w.businessName}, to ${w.bank.bankName} ${w.bank.accountNumber}`}
          consequences={[
            `${money(w.charges.total, w.currency)} leaves the wallet: ${money(w.amountKobo, w.currency)} to the bank and ${money(w.charges.total - w.amountKobo, w.currency)} in charges.`,
            "It goes to Paystack at once and usually lands within minutes.",
            "Every owner is emailed that Fowlex approved it.",
          ]}
          confirmLabel="Approve and send"
          onConfirm={async (reason) => {
            await authRequest(`/api/withdrawals/${w.id}`, "POST", { approve: true, reason });
            done("Withdrawal approved and sent");
            setActing(null);
            changed();
          }}
        />
      )}
      {w && (
        <ConfirmSheet
          open={acting === "reject"}
          onClose={() => setActing(null)}
          destructive
          title={`Reject ${money(w.amountKobo, w.currency)}`}
          subtitle={w.businessName}
          consequences={[
            `${money(w.charges.total, w.currency)} held for it goes back to the wallet, available at once.`,
            "Nothing is sent to the bank.",
            "Every owner is emailed, with your reason.",
          ]}
          reasonHint="The owners see this reason. Kept in the audit log with your name."
          confirmLabel="Reject it"
          onConfirm={async (reason) => {
            await authRequest(`/api/withdrawals/${w.id}`, "POST", { approve: false, reason });
            done("Withdrawal rejected; the money is back in the wallet");
            setActing(null);
            changed();
          }}
        />
      )}
      {w && data && (
        <ConfirmSheet
          open={acting === "retry"}
          onClose={() => setActing(null)}
          title={`Send ${money(w.amountKobo, w.currency)} again`}
          subtitle={`${w.businessName}, to ${w.bank.bankName} ${w.bank.accountNumber}`}
          consequences={[
            `${money(w.charges.total, w.currency)} is held on the wallet again (${money(data.wallet.availableKobo, data.wallet.currency)} available now) and sent to the same account.`,
            "It's a new transfer with its own reference; this one can't be sent again after.",
            "Refused if the business's bank account has changed or withdrawals are frozen.",
          ]}
          ready={data.wallet.availableKobo >= w.charges.total}
          notReadyReason="The wallet doesn't hold enough for it any more."
          confirmLabel="Send it again"
          onConfirm={async (reason) => {
            const again = await authRequest<{ status: string }>(`/api/withdrawals/${w.id}/retry`, "POST", { reason });
            done(`Sent again: ${STATUS[again.status]?.label.toLowerCase() ?? again.status}`);
            setActing(null);
            changed();
          }}
        />
      )}
      {w && (
        <ConfirmSheet
          open={acting === "remind"}
          onClose={() => setActing(null)}
          title="Email the owners about their bank account"
          subtitle={w.businessName}
          consequences={[
            `Every owner gets the email that told them it failed, again: "${w.failure}"`,
            "It adds the step: fix the business's bank account on the wallet page, then ask for the withdrawal again.",
            `${money(w.amountKobo, w.currency)} is back in their wallet already; nothing moves.`,
          ]}
          confirmLabel="Email the owners"
          onConfirm={async (reason) => {
            await authRequest(`/api/withdrawals/${w.id}/remind`, "POST", { reason });
            done("The owners were emailed");
            setActing(null);
          }}
        />
      )}
    </Sheet>
  );
}

function RiskBox({ w, deciding }: { w: DeskWithdrawal; deciding: boolean }) {
  const r = RISK[w.risk.level];
  return (
    <section
      aria-label="Why it's flagged"
      className={cn(
        "rounded-xl border p-4",
        w.risk.level === "high"
          ? "border-danger/30 bg-danger-subtle"
          : w.risk.level === "medium"
            ? "border-warning/30 bg-warning-subtle"
            : "border-success/30 bg-success-subtle",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={r.tone}>{r.label}</Badge>
        {deciding && <p className="text-sm text-fg">{r.hint}</p>}
      </div>
      {w.risk.signals.length > 0 ? (
        <ul className="mt-3 space-y-1.5 text-sm text-fg">
          {w.risk.signals.map((s) => (
            <li key={s.kind} className="flex items-start gap-2">
              <span
                aria-hidden
                className={cn(
                  "mt-1.5 size-1.5 shrink-0 rounded-full",
                  s.weight >= 3 ? "bg-danger" : s.weight === 2 ? "bg-warning" : "bg-fg-subtle",
                )}
              />
              {s.label}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-3 py-2.5">
      <dt className="shrink-0 text-fg-muted">{label}</dt>
      <dd className="flex min-w-0 items-center justify-end gap-2 text-right text-fg">{children}</dd>
    </div>
  );
}
