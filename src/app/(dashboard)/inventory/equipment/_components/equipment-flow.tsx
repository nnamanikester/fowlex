"use client";

import * as React from "react";
import { CircleCheck } from "lucide-react";

import { keepMethod, lastMethod, PAID } from "../../_components/stock-steps";
import { Field } from "@/components/auth";
import {
  AmountStep,
  ChoiceStep,
  ConfirmSentence,
  DayStep,
  FlowBar,
  FlowDone,
  FlowSheet,
  MoreDetail,
  nextAction,
  PickStep,
  Question,
  useFlow,
  useAdded,
} from "@/components/flow";
import { HelpLink } from "@/components/help/help-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { equipmentOrder, equipmentSentence, lifeChoices, lifeWords, type EquipmentStep } from "@/lib/assets/flow";
import { ASSET_KIND_LABELS, ASSET_KINDS, type AssetKind, DEFAULT_LIFE, LIMITS } from "@/lib/assets/rules";
import { type AuthError, asProblem } from "@/lib/auth/client";
import { naira } from "@/lib/flows/words";
import { PAID_WORDS, type PaidHow } from "@/lib/inventory/flow";
import { queuedOf, sendOrKeep, useRequestId } from "@/lib/offline/outbox";

/** Not a saved supplier. */
const NOT_SAVED = "none";

/** What each kind is, said under it, with how long it usually lasts. */
const KIND_DETAIL: Record<AssetKind, string> = {
  drinkers: "Bell or nipple drinkers",
  feeders: "Trough or tube feeders",
  brooders: "Brooder stoves, heaters, lamps",
  incubator: "For hatching eggs",
  generator: "Power when the grid is off",
  cages: "Battery cages for layers",
  vehicle: "A van, a truck, a motorbike",
  building: "A new house, a store, a borehole",
  other: "Anything else that lasts years",
};

/**
 * Equipment bought, one question a screen (docs/flows.md): what it is, what it cost, how long it
 * lasts (the kind's usual life chosen already), from whom (when suppliers are saved), paid or owed,
 * and the day. Then the sentence, with what it costs the farm a month, and Save. It's recorded as
 * the purchase it was (in spending) with the equipment made from it, through the outbox. Its name,
 * what it's worth at the end and notes are "More detail".
 */
export function EquipmentFlow({
  suppliers,
  today,
  have = false,
  onClose,
  onSaved,
}: {
  suppliers: { id: string; name: string; archived?: boolean }[];
  today: string;
  /** Equipment the farm already has, bought before: the same questions, named for it. */
  have?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  // A supplier added from "Who did you buy it from?" is chosen at once.
  const [open, keepAdded] = useAdded(React.useMemo(() => suppliers.filter((s) => !s.archived), [suppliers]));
  const [kind, setKind] = React.useState<AssetKind | null>(null);
  const [name, setName] = React.useState("");
  const [costKobo, setCostKobo] = React.useState<number | null>(null);
  const [months, setMonths] = React.useState<number | null>(null);
  const [supplierId, setSupplierId] = React.useState<string>(NOT_SAVED);
  const [payee, setPayee] = React.useState("");
  const [usualMethod] = React.useState(lastMethod);
  const [paid, setPaid] = React.useState<PaidHow | null>(usualMethod);
  const [date, setDate] = React.useState(today);
  const [salvageKobo, setSalvageKobo] = React.useState<number | null>(null);
  const [notes, setNotes] = React.useState("");
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [done, setDone] = React.useState<{ sentence: string; offline: boolean } | null>(null);
  const [requestId] = useRequestId();

  const path = equipmentOrder({ kind, suppliers: open.length > 0 });
  const order = path.order;
  const flow = useFlow<EquipmentStep>(order);
  const go = (step: EquipmentStep) => {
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

  const life = months ?? (kind ? DEFAULT_LIFE[kind] : 0);
  const named = name.trim() || (kind ? ASSET_KIND_LABELS[kind] : "");
  const supplier = open.find((s) => s.id === supplierId);
  const sentence = kind
    ? equipmentSentence(
        {
          kind,
          name: named,
          costKobo: costKobo ?? 0,
          salvageKobo: salvageKobo ?? 0,
          months: life,
          from: supplier?.name ?? payee,
          paid: paid ? PAID_WORDS[paid] : "",
          date,
        },
        today,
      )
    : "";

  const blocker: Partial<Record<EquipmentStep, string>> = {
    name: name.trim() ? undefined : "Say what it is, like Water pump.",
    cost: costKobo ? undefined : "Type what it cost.",
    paid: paid ? undefined : "Say how it was paid, or that it's still owed.",
  };
  const next = () => {
    setTried(true);
    if (blocker[flow.at]) return;
    go(order[flow.index + 1]);
  };

  const save = async () => {
    if (!kind || !paid || !costKobo) return;
    setBusy(true);
    setFailure(null);
    try {
      const sent = await sendOrKeep(
        "/api/assets",
        {
          name: named,
          kind,
          costKobo,
          salvageKobo: salvageKobo ?? 0,
          usefulLifeMonths: life,
          purchasedOn: date,
          paidBy: paid,
          supplierId: supplier?.id ?? null,
          payeeName: supplier ? "" : payee.trim(),
          notes: notes.trim(),
        },
        {
          requestId,
          label: `Bought ${named} for ${naira(costKobo)}`,
          // A supplier added here with no signal goes first; this waits for them.
          after: [queuedOf(supplier) && { requestId: queuedOf(supplier)!, field: "supplierId" }],
        },
      );
      keepMethod(paid);
      setDone({ sentence, offline: sent.queued });
      onSaved();
    } catch (e) {
      const problem = asProblem(e);
      setFailure(problem);
      const back = (
        { costKobo: "cost", usefulLifeMonths: "life", purchasedOn: "day", paidBy: "paid", kind: "kind" } as const
      )[problem.field as "costKobo"];
      if (back && order.includes(back)) flow.go(back);
    } finally {
      setBusy(false);
    }
  };

  const title = have ? "Add equipment you have" : "Buy equipment";
  if (done)
    return (
      <FlowSheet title={title} onClose={onClose} step="done" order={["done"]}>
        <FlowDone
          offline={done.offline}
          actions={
            <Button size="lg" fullWidth onClick={onClose}>
              Done
            </Button>
          }
        >
          <ConfirmSentence>{done.sentence}</ConfirmSentence>
        </FlowDone>
      </FlowSheet>
    );

  const problem = failure?.message ?? (tried ? blocker[flow.at] : undefined);
  const primary =
    flow.at === "confirm"
      ? { label: "Save", onClick: () => void save(), loading: busy, icon: <CircleCheck /> }
      : ["name", "cost", "life", "day"].includes(flow.at) || (flow.at === "paid" && paid)
        ? nextAction(next)
        : null;

  return (
    <FlowSheet
      title={title}
      onClose={() => !busy && onClose()}
      help={<HelpLink screen="sheet:equipment" />}
      index={flow.index}
      count={path.settled ? order.length : null}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />}
    >
      {flow.at === "kind" && (
        <Question title={have ? "What is it?" : "What did you buy?"}>
          <ChoiceStep<AssetKind>
            value={kind}
            onChoose={(k) => {
              setKind(k);
              // A new kind starts from its own usual life.
              if (k !== kind) setMonths(null);
              go(k === "other" ? "name" : "cost");
            }}
            options={ASSET_KINDS.map((k) => ({
              value: k,
              title: ASSET_KIND_LABELS[k],
              detail: `${KIND_DETAIL[k]} · lasts about ${lifeWords(DEFAULT_LIFE[k])}`,
            }))}
          />
        </Question>
      )}

      {flow.at === "name" && (
        <Question title="What is it called?">
          <Field id="name" label="Name">
            {(a11y) => (
              <Input
                {...a11y}
                value={name}
                maxLength={LIMITS.name}
                placeholder="Water pump"
                autoComplete="off"
                aria-invalid={(tried && !!blocker.name) || undefined}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && next()}
                className="h-14 text-lg sm:text-lg"
              />
            )}
          </Field>
        </Question>
      )}

      {flow.at === "cost" && kind && (
        <Question title={`What did the ${named.toLowerCase()} cost?`} hint="All of it, with delivery and fitting.">
          <AmountStep
            id="costKobo"
            label="Cost"
            value={costKobo}
            onChange={setCostKobo}
            invalid={tried && !!blocker.cost}
          />
        </Question>
      )}

      {flow.at === "life" && kind && (
        <Question
          title="How long will it last?"
          hint="Its cost is shared over these months, so no one month carries it all."
        >
          <ChoiceStep<string>
            value={String(life)}
            onChoose={(m) => {
              setMonths(Number(m));
              go(order[flow.index + 1]);
            }}
            options={lifeChoices(kind).map((m) => ({
              value: String(m),
              title: lifeWords(m),
              detail:
                m === DEFAULT_LIFE[kind]
                  ? `Usual for ${ASSET_KIND_LABELS[kind].toLowerCase()}`
                  : costKobo
                    ? `${naira(Math.floor(costKobo / m))} a month`
                    : undefined,
            }))}
          />
        </Question>
      )}

      {flow.at === "supplier" && (
        <Question title="Who did you buy it from?">
          <PickStep
            label="Search suppliers"
            value={supplierId}
            options={[
              ...open.map((s) => ({ id: s.id, title: s.name })),
              { id: NOT_SAVED, title: "Someone else", detail: "Not a saved supplier" },
            ]}
            onPick={(id) => {
              setSupplierId(id);
              go("paid");
            }}
            add={{
              kind: "supplier",
              onAdded: (s) => {
                keepAdded(s);
                setSupplierId(s.id);
                go("paid");
              },
            }}
          />
        </Question>
      )}

      {flow.at === "paid" && (
        <Question title="Is it paid?">
          <ChoiceStep
            options={PAID}
            value={paid}
            usual={usualMethod}
            onChoose={(m) => {
              setPaid(m);
              go("day");
            }}
          />
        </Question>
      )}

      {flow.at === "day" && (
        <Question title="When was it bought?" hint={have ? "Your best guess is fine." : undefined}>
          <DayStep value={date} onChange={setDate} today={today} />
        </Question>
      )}

      {flow.at === "confirm" && kind && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>{sentence}</ConfirmSentence>
            <MoreDetail>
              {kind !== "other" && (
                <Field id="name" label="Its name" hint="When you have more than one: “Perkins 20 kVA”">
                  {(a11y) => (
                    <Input
                      {...a11y}
                      maxLength={LIMITS.name}
                      placeholder={ASSET_KIND_LABELS[kind]}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  )}
                </Field>
              )}
              {!supplier && (
                <Field id="payeeName" label="Who was paid" hint="Optional: “Mama Bisi”, “the welder”">
                  {(a11y) => (
                    <Input {...a11y} maxLength={200} value={payee} onChange={(e) => setPayee(e.target.value)} />
                  )}
                </Field>
              )}
              <Field id="salvageKobo" label="Worth at the end" hint="Scrap or resale; often nothing">
                {(a11y) => <MoneyInput {...a11y} value={salvageKobo} onChange={setSalvageKobo} placeholder="0" />}
              </Field>
              <Field id="notes" label="Notes" hint="Optional: serial number, where it is">
                {(a11y) => (
                  <Input {...a11y} maxLength={LIMITS.notes} value={notes} onChange={(e) => setNotes(e.target.value)} />
                )}
              </Field>
            </MoreDetail>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
