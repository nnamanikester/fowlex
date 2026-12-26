"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, LoaderCircle, Send } from "lucide-react";

import { ChangePayFlow } from "./change-pay-flow";
import { ConfirmSentence, FlowBar, FlowDone, FlowSheet, PickStep, Question, useFlow, YesNo } from "@/components/flow";
import { FormAlert } from "@/components/auth";
import { HelpLink } from "@/components/help/help-link";
import { ChargeSummary } from "@/components/payments/charge-summary";
import { Button } from "@/components/ui/button";
import { type AuthError, apiRequest, asProblem } from "@/lib/auth/client";
import { naira } from "@/lib/flows/words";
import { formatMoney } from "@/lib/money";
import type { Charges } from "@/lib/money/charges";
import {
  lineExtras,
  monthOnly,
  paidLines,
  payRunOrder,
  type PayRunStep,
  payRunSentence,
  sendableLines,
  sentWords,
} from "@/lib/payroll/flow";
import type { RunLine, RunView } from "@/lib/payroll/service";

export type PayRunPreview = {
  people: { name: string; amountKobo: number }[];
  charges: Charges;
  availableKobo: number;
  enough: boolean;
};
type Result = { name: string; status: string; message?: string };

const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

/**
 * A month's pay, one question a screen (docs/flows.md): "Pay everyone as usual?" Yes goes to the
 * sentence and Approve, two taps with the total in sight; No asks whose pay is different, one
 * person at a time (change-pay-flow.tsx). Once approved, and when it can be done here (online
 * payments, allowed to pay, someone with a bank account), the last step sends it from the wallet
 * through Paystack: who gets what, the charges on all of it, and whether the wallet covers it.
 * Nothing is sent until Send is tapped. Opened on an approved month, it's that step alone.
 */
export function PayRunFlow({
  run: initial,
  canSend,
  onClose,
}: {
  run: RunView;
  /** Paystack from the wallet can be offered (online payments, and allowed to pay). */
  canSend: boolean;
  /** Closed, with whether anything was saved (so the page works it out again). */
  onClose: (changed: boolean) => void;
}) {
  const [run, setRun] = React.useState(initial);
  const [approvedHere, setApprovedHere] = React.useState(false);
  const [usual, setUsual] = React.useState<boolean | null>(null);
  const [changing, setChanging] = React.useState<RunLine | null>(null);
  const [said, setSaid] = React.useState<string | null>(null);
  const [changed, setChanged] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [preview, setPreview] = React.useState<PayRunPreview | null>(null);
  const [results, setResults] = React.useState<Result[] | null>(null);
  const [done, setDone] = React.useState<"approved" | "sent" | null>(null);

  const startedApproved = initial.status === "approved";
  const sends = canSend && (startedApproved || sendableLines(run.lines).length > 0);
  const { order, settled } = payRunOrder({ usual, approved: startedApproved, sends });
  const flow = useFlow(order);
  const go = (step: PayRunStep) => {
    setFailure(null);
    flow.go(step);
  };
  // Once it's approved there's no going back to the questions: reopening is on the page.
  const back = flow.back && run.status === "draft" ? () => (setFailure(null), flow.back!()) : null;

  const month = monthOnly(run.period);
  const paid = paidLines(run.lines);
  const total = paid.reduce((n, l) => n + l.netKobo, 0);

  // The send step asks the server for who gets what and the charges once it's approved.
  const at = flow.at;
  React.useEffect(() => {
    if (at !== "send" || run.status !== "approved" || preview) return;
    let live = true;
    apiRequest<PayRunPreview>(`/api/payroll/${run.id}/pay`, "GET").then(
      (p) => live && setPreview(p),
      (e) => live && setFailure(asProblem(e)),
    );
    return () => {
      live = false;
    };
  }, [at, run.id, run.status, preview]);

  const approve = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const approved = await apiRequest<RunView>(`/api/payroll/${run.id}/approve`, "POST", { version: run.version });
      setRun(approved);
      setApprovedHere(true);
      setChanged(true);
      if (sends && sendableLines(approved.lines).length > 0) go("send");
      else setDone("approved");
    } catch (e) {
      setFailure(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const sent = await apiRequest<{ run: RunView; results: Result[] }>(`/api/payroll/${run.id}/pay`, "POST");
      setRun(sent.run);
      setResults(sent.results);
      setChanged(true);
      setDone("sent");
    } catch (e) {
      setFailure(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  const close = () => !busy && onClose(changed);
  const money = (m: number) => formatMoney(m, preview?.charges.currency ?? "NGN");

  if (changing)
    return (
      <ChangePayFlow
        line={changing}
        run={run}
        onClose={() => setChanging(null)}
        onSaved={(saved, sentence) => {
          setRun(saved);
          setChanged(true);
          setSaid(sentence);
          setChanging(null);
        }}
      />
    );

  if (done)
    return (
      <FlowSheet title={`Pay ${month}`} onClose={close} step="done" order={["done"]}>
        <FlowDone
          title={done === "sent" ? "Sent" : "Approved"}
          actions={
            <Button size="lg" fullWidth onClick={close}>
              Done
            </Button>
          }
        >
          {done === "sent" && results ? (
            <div className="space-y-3">
              <ConfirmSentence>{sentWords(results)}</ConfirmSentence>
              {results
                .filter((r) => r.status === "failed")
                .map((r) => (
                  <FormAlert key={r.name} title={`${r.name}: ${r.message ?? "Paystack refused it."}`} />
                ))}
            </div>
          ) : (
            <div className="space-y-3">
              <ConfirmSentence>
                {month}&apos;s pay is approved: {naira(run.totals.netKobo)} to {people(run.totals.people)}.
              </ConfirmSentence>
              <p className="text-base text-fg-muted">
                Pay each person, then mark their payslip paid on this page. Payslips are ready to download.
              </p>
            </div>
          )}
        </FlowDone>
      </FlowSheet>
    );

  const primary =
    at === "who"
      ? {
          label: (
            <>
              That&apos;s everyone, next <ArrowRight />
            </>
          ),
          onClick: () => go("confirm"),
        }
      : at === "confirm"
        ? {
            label: `Approve ${naira(total)}`,
            onClick: () => void approve(),
            loading: busy,
            icon: <CheckCircle2 />,
          }
        : at === "send" && preview?.enough
          ? { label: `Send ${money(preview.charges.total)}`, onClick: () => void send(), loading: busy, icon: <Send /> }
          : null;

  return (
    <FlowSheet
      title={at === "send" ? `Send ${month}'s pay` : `Pay ${month}`}
      help={<HelpLink screen="sheet:pay-run" />}
      onClose={close}
      index={startedApproved ? undefined : flow.index}
      count={settled ? order.length : null}
      step={at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={failure?.message} busy={busy} />}
    >
      {at === "usual" && (
        <Question
          title="Pay everyone as usual?"
          hint={`${month}'s pay, worked out from salaries, attendance, closed batches and advances.`}
        >
          <div className="space-y-4">
            <RunList lines={run.lines} total={total} />
            <YesNo
              value={usual}
              yes="Yes, pay everyone as usual"
              yesDetail={`${naira(total)} to ${people(paid.length)}`}
              no="No, someone's pay is different"
              noDetail="A bonus, something taken off, or someone not paid this month"
              onAnswer={(yes) => {
                setUsual(yes);
                go(yes ? "confirm" : "who");
              }}
            />
          </div>
        </Question>
      )}

      {at === "who" && (
        <Question title="Whose pay is different?" hint="Tap someone to change their pay.">
          <div className="space-y-4">
            {said && (
              <p role="status" className="rounded-xl bg-success-subtle px-4 py-3 text-base text-fg">
                {said}
              </p>
            )}
            <PickStep
              label="Search people"
              value={null}
              options={run.lines.map((l) => ({
                id: l.id,
                title: l.name,
                detail: [l.excluded ? "Not paid this month" : `${naira(l.netKobo)} to pay`, l.basis, lineExtras(l)]
                  .filter(Boolean)
                  .join(" · "),
              }))}
              onPick={(id) => setChanging(run.lines.find((l) => l.id === id) ?? null)}
            />
          </div>
        </Question>
      )}

      {at === "confirm" && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>{payRunSentence(run.lines, run.period)}</ConfirmSentence>
            {sends && (
              <p className="text-base text-fg-muted">
                Next you&apos;ll see the charges, and send it from the wallet. Nothing is sent before then.
              </p>
            )}
          </div>
        </Question>
      )}

      {at === "send" && (
        <Question
          title={approvedHere ? "Approved. Send it now?" : "Send it from the wallet?"}
          hint="Through Paystack: one transfer each."
        >
          {failure && !preview ? null : !preview ? (
            <p className="flex items-center gap-2 text-base text-fg-muted">
              <LoaderCircle className="size-4 animate-spin" aria-hidden /> Working out the charges…
            </p>
          ) : (
            <div className="space-y-5">
              <ul aria-label="Who gets paid" className="divide-y divide-line rounded-xl border border-line">
                {preview.people.map((p) => (
                  <li key={p.name} className="flex items-center justify-between gap-3 px-4 py-2.5 text-base">
                    <span className="text-fg">{p.name}</span>
                    <span className="num font-semibold text-fg-heading">{money(p.amountKobo)}</span>
                  </li>
                ))}
              </ul>
              <ChargeSummary charges={preview.charges} />
              <dl className="num grid grid-cols-2 gap-y-2 text-base">
                <dt className="text-fg-muted">In your wallet to spend</dt>
                <dd className={preview.enough ? "text-right text-fg" : "text-right font-semibold text-danger-fg"}>
                  {money(preview.availableKobo)}
                </dd>
              </dl>
              {!preview.enough && (
                <FormAlert title="Your wallet doesn't cover all of it.">
                  <p>
                    <Link href="/wallet" className="font-semibold text-brand-fg underline">
                      Top up the wallet
                    </Link>
                    , then pay from this page. Everyone stays owed until then.
                  </p>
                </FormAlert>
              )}
              {approvedHere && (
                <p className="text-base text-fg-muted">Or close this and send it later from this page.</p>
              )}
            </div>
          )}
        </Question>
      )}
    </FlowSheet>
  );
}

/** Everyone in the month's pay, what they get, and the total. */
function RunList({ lines, total }: { lines: RunLine[]; total: number }) {
  return (
    <div className="rounded-xl border border-line">
      <ul aria-label="Everyone's pay" className="max-h-72 divide-y divide-line overflow-y-auto">
        {lines.map((l) => (
          <li key={l.id} className="flex items-start justify-between gap-3 px-4 py-2.5">
            <span className="min-w-0">
              <span className="block font-semibold text-fg">{l.name}</span>
              <span className="block text-sm text-fg-muted">{l.basis}</span>
              {lineExtras(l) && <span className="num block text-sm text-fg-muted">{lineExtras(l)}</span>}
            </span>
            <span className="num shrink-0 font-semibold text-fg">{l.excluded ? "Not paid" : naira(l.netKobo)}</span>
          </li>
        ))}
      </ul>
      <p className="num flex justify-between gap-3 border-t border-line px-4 py-2.5 text-base font-bold text-fg-heading">
        <span>In all</span>
        <span>{naira(total)}</span>
      </p>
    </div>
  );
}
