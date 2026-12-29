"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, PackageX, Share2 } from "lucide-react";

import {
  ChoiceStep,
  ConfirmSentence,
  FlowBar,
  FlowDone,
  FlowSheet,
  nextAction,
  Question,
  TextStep,
  useFlow,
} from "@/components/flow";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { type AuthError, apiRequest, asProblem } from "@/lib/auth/client";
import { formatRange } from "@/lib/dates";
import { amountWords } from "@/lib/inventory/flow";
import type { StoreCheckView } from "@/lib/inventory/store-check";

const day = (d: string) => formatRange({ from: d, to: d });
type Step = "decide" | "note" | "confirm";

/**
 * The store check (Phase 14.5), for owners: a count that found more gone than the birds could use.
 * Each opens to choose, one question a screen: share it to the batches anyway, or record the extra
 * as lost, with what happened. Nothing shows with none waiting.
 */
export function StoreChecks({ checks }: { checks: StoreCheckView[] }) {
  const [open, setOpen] = React.useState<StoreCheckView | null>(null);
  if (!checks.length && !open) return null;
  return (
    <>
      {checks.length > 0 && (
        <Panel
          title="Check the store"
          description="More went than the birds could use. Say whether it was eaten or lost."
          label="Store checks"
          flush
        >
          <ul className="divide-y divide-line">
            {checks.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setOpen(c)}
                  className="focus-ring flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-subtle"
                >
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block font-semibold text-fg">{c.text}</span>
                    <span className="block text-sm text-fg-muted">
                      {c.name}, counted {day(c.date)}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {open && <Decide check={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function Decide({ check, onClose }: { check: StoreCheckView; onClose: () => void }) {
  const router = useRouter();
  const [decision, setDecision] = React.useState<"share" | "lost" | null>(null);
  const [note, setNote] = React.useState("");
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const order: Step[] = decision === "lost" ? ["decide", "note", "confirm"] : ["decide", "confirm"];
  const flow = useFlow<Step>(order);
  const extra = amountWords(check.extra, check.unit);
  const kept = amountWords(Math.max(0, check.used - check.extra), check.unit);
  const sentence =
    decision === "lost"
      ? `${extra.replace(/^./, (c) => c.toUpperCase())} of ${check.name} lost: “${note.trim()}”. The batches keep ${check.expected > 0 ? kept : "none of it"}, what their birds could ${check.kind === "feed" ? "eat" : "use"}.`
      : `Share all ${amountWords(check.used, check.unit)} of ${check.name} to the batches, as it was.`;

  const go = (step: Step) => {
    setTried(false);
    setFailure(null);
    flow.go(step);
  };
  const save = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await apiRequest(`/api/inventory/store-checks/${check.id}`, "POST", {
        version: check.version,
        decision,
        note: note.trim(),
      });
      setDone(decision === "lost" ? "Recorded as lost. The batches keep what they ate." : "Shared to the batches.");
      router.refresh();
    } catch (e) {
      setFailure(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  const title = "Check the store";
  if (done)
    return (
      <FlowSheet title={title} onClose={onClose} step="done" order={["done"]}>
        <FlowDone
          title="Saved"
          actions={
            <Button size="lg" fullWidth onClick={onClose}>
              Done
            </Button>
          }
        >
          <ConfirmSentence>{done}</ConfirmSentence>
        </FlowDone>
      </FlowSheet>
    );

  const blocked = flow.at === "note" && !note.trim() ? "Say what happened, in a few words." : undefined;
  const problem = failure?.message ?? (tried ? blocked : undefined);
  const primary =
    flow.at === "confirm"
      ? { label: "Save", onClick: () => void save(), loading: busy }
      : flow.at === "note"
        ? nextAction(() => {
            setTried(true);
            if (!blocked) go("confirm");
          })
        : null;

  return (
    <FlowSheet
      title={title}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={decision ? order.length : null}
      step={flow.at}
      order={order}
      bar={
        <FlowBar
          onBack={flow.back ? () => go(order[flow.index - 1]) : null}
          primary={primary}
          problem={problem}
          busy={busy}
        />
      }
    >
      {flow.at === "decide" && (
        <Question
          title={check.text.replace(/ Check the store\.$/, "")}
          hint={`${check.name}: ${amountWords(check.used, check.unit)} went from ${day(check.from)} to ${day(check.date)}${
            check.kind === "feed"
              ? `; the birds could eat about ${amountWords(check.expected, check.unit).replace(/^about /, "")}.`
              : "."
          }`}
        >
          <ChoiceStep<"share" | "lost">
            value={decision}
            onChoose={(d) => {
              setDecision(d);
              go(d === "lost" ? "note" : "confirm");
            }}
            options={[
              {
                value: "share",
                title: "Share it to the batches anyway",
                detail: "It was eaten, or used: the batches carry it all",
                icon: <Share2 aria-hidden />,
              },
              {
                value: "lost",
                title: "Record the extra as lost",
                detail: `${extra.replace(/^./, (c) => c.toUpperCase())} lost, not ${check.kind === "feed" ? "feed" : "used"}: the batches keep what they could use`,
                icon: <PackageX aria-hidden />,
              },
            ]}
          />
        </Question>
      )}

      {flow.at === "note" && (
        <Question title="What happened?" hint="A few words for the records, like “bags missing from the store”.">
          <TextStep
            id="check-note"
            label="What happened?"
            value={note}
            maxLength={500}
            onChange={setNote}
            onDone={() => {
              setTried(true);
              if (note.trim()) go("confirm");
            }}
            invalid={tried && !!blocked}
          />
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <ConfirmSentence>{sentence}</ConfirmSentence>
        </Question>
      )}
    </FlowSheet>
  );
}
