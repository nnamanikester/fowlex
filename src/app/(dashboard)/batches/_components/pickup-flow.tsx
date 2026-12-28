"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CircleCheck } from "lucide-react";
import { toast } from "sonner";

import { n, WholeField } from "./chick-steps";
import { PlacementCheck } from "./placement-check";
import {
  ConfirmSentence,
  CountStep,
  DayStep,
  FlowBar,
  FlowSheet,
  MoreDetail,
  nextAction,
  Question,
  useFlow,
} from "@/components/flow";
import { HelpLink } from "@/components/help/help-link";
import { type AuthError } from "@/lib/auth/client";
import { queuedOf, refreshWhenOnline, sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import type { BatchView, PlacementWarning } from "@/lib/batches/service";
import { dayWords } from "@/lib/flows/words";
import type { HouseView } from "@/lib/houses/service";
import { cn } from "@/lib/utils";

type Step = "count" | "day" | "confirm";
const ORDER: Step[] = ["count", "day", "confirm"];

/**
 * Booked chicks collected and put in the house, one question a screen (docs/flows.md): how many
 * came (the chicks paid for, to start with), the day, and one sentence to confirm. The house is the
 * one booked; changing it, the dead on arrival and free extras sit under "More detail". Fewer than
 * paid for is said plainly as what the hatchery owes.
 */
export function PickUpFlow({
  batch,
  houses,
  today,
  onClose,
}: {
  batch: BatchView;
  houses: HouseView[];
  today: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const booked = batch.bookedChicks ?? batch.delivered - batch.freeExtras;
  const hatchery = batch.supplierName || "The hatchery";
  const [count, setCount] = React.useState(booked);
  const [dead, setDead] = React.useState(0);
  const [extras, setExtras] = React.useState(0);
  const [houseId, setHouseId] = React.useState(batch.houseId);
  const [on, setOn] = React.useState(batch.placedOn < today ? batch.placedOn : today);
  const [tried, setTried] = React.useState(false);
  const [warnings, setWarnings] = React.useState<PlacementWarning[] | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  const flow = useFlow(ORDER);
  const [requestId] = useRequestId();
  const usable = houses.filter((h) => h.status !== "retired" || h.id === batch.houseId);
  const house = usable.find((h) => h.id === houseId);
  const delivered = count + extras;
  const placed = delivered - dead;
  const short = Math.max(0, booked - count);

  const problem =
    failure?.message ??
    (tried && flow.at === "count" && count < 1 ? "Say how many chicks came." : undefined) ??
    (flow.at === "confirm" && placed < 1 ? "At least one chick must be alive to go in." : undefined);
  const move = (to: () => void) => {
    setTried(false);
    setFailure(null);
    setWarnings(null);
    to();
  };

  const save = async (confirm = false) => {
    if (placed < 1) return;
    setBusy(true);
    setFailure(null);
    try {
      const sent = await sendOrKeep<BatchView>(
        `/api/batches/${batch.id}/pickup`,
        {
          delivered,
          deadOnArrival: dead,
          freeExtras: extras,
          houseId,
          pickedUpOn: on,
          version: batch.version,
          confirm,
        },
        {
          requestId,
          label: `${n(placed)} chicks picked up for ${house?.name ?? batch.houseName}`,
          after: [queuedOf(batch) && { requestId: queuedOf(batch)!, field: "batchId" }],
        },
      );
      if (sent.queued) {
        toast.success(`${n(placed)} chicks picked up, saved on this phone. It sends by itself when you're online.`);
        refreshWhenOnline(router);
        return onClose();
      }
      const saved = sent.result;
      toast.success(
        `${saved.code} is in ${saved.houseName}: ${n(saved.placed)} birds.` +
          (saved.shortfall ? ` ${saved.supplierName || "The hatchery"} owes you ${n(saved.shortfall)} chicks.` : ""),
      );
      router.refresh();
      onClose();
    } catch (e) {
      const err = e as AuthError;
      if (err.code === "needs_confirmation") setWarnings((err.details as { warnings: PlacementWarning[] }).warnings);
      else setFailure(err);
    } finally {
      setBusy(false);
    }
  };

  const when = on === today ? "today" : `on ${dayWords(on, today)}`;
  const sentence =
    `${n(placed)} chick${placed === 1 ? "" : "s"} go into ${house?.name ?? batch.houseName} ${when}` +
    (dead ? `, ${n(dead)} dead on arrival` : "") +
    `, and ${batch.code} starts at day ${batch.ageAtPlacementDays}.` +
    (short ? ` ${hatchery} owes you ${n(short)} chick${short === 1 ? "" : "s"}.` : "");

  const primary =
    flow.at === "confirm"
      ? { label: `Put ${n(placed)} in`, onClick: () => void save(), loading: busy, icon: <CircleCheck /> }
      : nextAction(() => {
          setTried(true);
          if (flow.at === "count" && count < 1) return;
          move(flow.next);
        });

  return (
    <FlowSheet
      title="Chicks picked up"
      help={<HelpLink screen="sheet:pick-up" />}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={ORDER.length}
      step={flow.at}
      order={ORDER}
      bar={
        warnings ? (
          <PlacementCheck
            warnings={warnings}
            busy={busy}
            goLabel="Put them in anyway"
            onBack={() => setWarnings(null)}
            onGo={() => void save(true)}
          />
        ) : (
          <FlowBar onBack={flow.back && (() => move(flow.back!))} primary={primary} problem={problem} busy={busy} />
        )
      }
    >
      {flow.at === "count" && (
        <Question
          title="How many chicks came?"
          hint={`You paid ${batch.supplierName || "the hatchery"} for ${n(booked)}.`}
        >
          <div className="space-y-4">
            <CountStep
              id="delivered"
              label="Chicks"
              unit="chick"
              value={count}
              onChange={setCount}
              max={1_000_000}
              invalid={tried && count < 1}
            />
            {short > 0 && (
              <p className="rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-base text-fg">
                That&apos;s {n(short)} fewer than you paid for: {hatchery.replace(/^The/, "the")} owes you {n(short)}.
                What you paid stays as it was.
              </p>
            )}
          </div>
        </Question>
      )}

      {flow.at === "day" && (
        <Question title="When did they go in?">
          <DayStep
            value={on}
            onChange={setOn}
            today={today}
            also={batch.placedOn < today ? { label: "The day booked", day: batch.placedOn } : null}
          />
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>{sentence}</ConfirmSentence>
            <MoreDetail>
              <fieldset className="min-w-0 space-y-2">
                <legend className="text-sm font-semibold text-fg">Into house</legend>
                <div className="flex flex-wrap gap-2">
                  {usable.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      aria-pressed={houseId === h.id}
                      onClick={() => setHouseId(h.id)}
                      className={cn(
                        "focus-ring min-h-11 rounded-full border px-4 text-sm font-semibold",
                        houseId === h.id
                          ? "border-brand bg-brand-subtle text-brand-fg"
                          : "border-line bg-surface text-fg-muted",
                      )}
                    >
                      {h.name}
                    </button>
                  ))}
                </div>
              </fieldset>
              <div className="grid grid-cols-2 gap-3">
                <WholeField id="deadOnArrival" label="Dead on arrival" value={dead} onChange={setDead} />
                <WholeField
                  id="freeExtras"
                  label="Free extras"
                  hint="Not paid for"
                  value={extras}
                  onChange={setExtras}
                />
              </div>
            </MoreDetail>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
