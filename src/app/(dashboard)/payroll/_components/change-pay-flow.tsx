"use client";

import * as React from "react";
import { CircleCheck, Gift, MinusCircle, RotateCcw, UserCheck, UserX } from "lucide-react";

import {
  AmountStep,
  ChoiceStep,
  ConfirmSentence,
  FlowBar,
  FlowSheet,
  nextAction,
  type Option,
  Question,
  useFlow,
} from "@/components/flow";
import { Field } from "@/components/auth";
import { HelpLink } from "@/components/help/help-link";
import { Input } from "@/components/ui/input";
import { type AuthError, apiRequest, asProblem } from "@/lib/auth/client";
import { naira } from "@/lib/flows/words";
import { adjusted, type Change, changeOrder, changeSentence, lowerFirst, monthOnly, netWith } from "@/lib/payroll/flow";
import type { RunLine, RunView } from "@/lib/payroll/service";

/**
 * One person's pay this month, changed one question a screen (docs/flows.md): what's different (a
 * bonus, something taken off, not paid this month, or back to as worked out), how much when it's
 * money, then the sentence. Saved on the month's pay, which is worked out again.
 */
export function ChangePayFlow({
  line,
  run,
  onClose,
  onSaved,
}: {
  line: RunLine;
  run: Pick<RunView, "id" | "version" | "period">;
  onClose: () => void;
  onSaved: (run: RunView, sentence: string) => void;
}) {
  const [what, setWhat] = React.useState<Change | null>(null);
  const [bonus, setBonus] = React.useState<number | null>(line.bonusKobo || null);
  const [deduction, setDeduction] = React.useState<number | null>(line.deductionKobo || null);
  const [note, setNote] = React.useState(line.deductionNote);
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  const { order, settled } = changeOrder(what);
  const flow = useFlow(order);
  const go = (step: (typeof order)[number]) => {
    setTried(false);
    setFailure(null);
    flow.go(step);
  };
  const back = flow.back
    ? () => {
        setTried(false);
        setFailure(null);
        flow.back!();
      }
    : null;

  const first = line.name.split(" ")[0];
  const month = monthOnly(run.period);
  const amount = what === "bonus" ? (bonus ?? 0) : what === "deduction" ? (deduction ?? 0) : 0;
  const a = what ? adjusted(line, what, amount, note) : null;
  const blocker =
    flow.at === "bonus" && !bonus
      ? "Type how much the bonus is."
      : flow.at === "deduction" && !deduction
        ? "Type how much comes off."
        : flow.at === "deduction" && !note.trim()
          ? "Say what it's for, so it shows on the payslip."
          : undefined;
  const next = () => {
    setTried(true);
    if (!blocker) go("confirm");
  };

  const save = async () => {
    if (!a || !what) return;
    setBusy(true);
    setFailure(null);
    try {
      const saved = await apiRequest<RunView>(`/api/payroll/${run.id}/lines/${line.employeeId}`, "PATCH", {
        ...a,
        version: run.version,
      });
      onSaved(saved, changeSentence(line, what, a, run.period));
    } catch (e) {
      setFailure(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  const changed = line.bonusKobo > 0 || line.deductionKobo > 0;
  const options: Option<Change>[] = [
    {
      value: "bonus",
      title: line.bonusKobo ? "Change the bonus" : "A bonus",
      detail: line.bonusKobo ? `${naira(line.bonusKobo)} now` : `Added to ${month}'s pay`,
      icon: <Gift aria-hidden />,
    },
    {
      value: "deduction",
      title: line.deductionKobo ? "Change what comes off" : "Take something off",
      detail: line.deductionKobo
        ? `${naira(line.deductionKobo)} for ${lowerFirst(line.deductionNote)} now`
        : "A breakage or a loan: it shows on the payslip",
      icon: <MinusCircle aria-hidden />,
    },
    line.excluded
      ? { value: "pay", title: `Pay ${first} this month after all`, icon: <UserCheck aria-hidden /> }
      : {
          value: "skip",
          title: "Not paid this month",
          detail: `Left out of ${month}'s pay`,
          icon: <UserX aria-hidden />,
        },
    ...(changed
      ? [
          {
            value: "reset" as const,
            title: "Back to as worked out",
            detail: `No bonus, nothing taken off: ${line.basis}`,
            icon: <RotateCcw aria-hidden />,
          },
        ]
      : []),
  ];

  const problem = failure?.message ?? (tried ? blocker : undefined);
  const primary =
    flow.at === "confirm"
      ? { label: "Save", onClick: () => void save(), loading: busy, icon: <CircleCheck /> }
      : flow.at === "bonus" || flow.at === "deduction"
        ? nextAction(next)
        : null;

  return (
    <FlowSheet
      title={`Change ${first}'s pay`}
      help={<HelpLink screen="sheet:pay-run" />}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={settled ? order.length : null}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />}
    >
      {flow.at === "what" && (
        <Question
          title={`What's different for ${first} this month?`}
          hint={`${line.basis}. ${line.excluded ? "Not paid this month" : `${naira(line.netKobo)} to pay`}.`}
        >
          <ChoiceStep
            options={options}
            value={what}
            onChoose={(c) => {
              setWhat(c);
              go(c === "bonus" || c === "deduction" ? c : "confirm");
            }}
          />
        </Question>
      )}

      {flow.at === "bonus" && (
        <Question title="How much is the bonus?">
          <AmountStep id="bonusKobo" label="Bonus" value={bonus} onChange={setBonus} invalid={tried && !bonus} />
        </Question>
      )}

      {flow.at === "deduction" && (
        <Question title="How much comes off?" hint="It shows on their payslip with what it's for.">
          <div className="space-y-5">
            <AmountStep
              id="deductionKobo"
              label="Taken off"
              value={deduction}
              onChange={setDeduction}
              invalid={tried && !deduction}
            />
            <Field id="deductionNote" label="What for">
              {(a11y) => (
                <Input
                  {...a11y}
                  maxLength={120}
                  value={note}
                  aria-invalid={(tried && !!deduction && !note.trim()) || undefined}
                  placeholder="Broken feeder"
                  onChange={(e) => setNote(e.target.value)}
                  className="h-14 text-lg sm:text-lg"
                />
              )}
            </Field>
          </div>
        </Question>
      )}

      {flow.at === "confirm" && what && a && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>{changeSentence(line, what, a, run.period)}</ConfirmSentence>
            {!a.excluded && (
              <dl className="num space-y-1.5 rounded-xl bg-surface-subtle p-4 text-base">
                <div className="flex justify-between gap-3">
                  <dt className="text-fg-muted">Pay earned</dt>
                  <dd>{naira(line.grossKobo)}</dd>
                </div>
                {a.bonusKobo > 0 && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-fg-muted">Bonus</dt>
                    <dd>+ {naira(a.bonusKobo)}</dd>
                  </div>
                )}
                {a.deductionKobo > 0 && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-fg-muted">{a.deductionNote || "Taken off"}</dt>
                    <dd>− {naira(a.deductionKobo)}</dd>
                  </div>
                )}
                {line.advanceKobo > 0 && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-fg-muted">Advance taken back</dt>
                    <dd>− {naira(line.advanceKobo)}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-3 border-t border-line pt-1.5 font-semibold">
                  <dt>To pay</dt>
                  <dd>{naira(netWith(line, a))}</dd>
                </div>
              </dl>
            )}
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
