"use client";

import * as React from "react";
import { Plus, Sparkles, Trash2 } from "lucide-react";

import {
  AnswerRow,
  Answers,
  ChoiceStep,
  ConfirmSentence,
  CountStep,
  FlowBar,
  FlowSheet,
  MoreDetail,
  nextAction,
  type Option,
  Question,
  QuestionSheet,
  TextStep,
  useFlow,
} from "@/components/flow";
import { Field } from "@/components/auth";
import { HelpLink } from "@/components/help/help-link";
import { Button } from "@/components/ui/button";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Textarea } from "@/components/ui/input";
import { KEPT_ON_PHONE, changeOrKeep } from "@/lib/offline/change";
import {
  HOUSE_STATUSES,
  HOUSE_SYSTEMS,
  HOUSE_VENTILATION,
  type HouseInput,
  STATUS_LABELS,
  suggestedCapacity,
  SYSTEM_LABELS,
  tidyName,
  validateHouse,
  VENTILATION_LABELS,
} from "@/lib/houses/rules";
import type { HouseView } from "@/lib/houses/service";
import { useAction } from "@/lib/use-action";
import type { Prefill, Queued } from "@/components/flow/frame";
import { newObjectId } from "@/lib/offline/object-id";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";

const count = (n: number) => n.toLocaleString("en-NG");

/** The answer most of the farm's houses give: a new one is usually built the same way. */
function mostOf<K extends "system" | "ventilation">(houses: HouseView[], key: K): HouseView[K] | null {
  const counts = new Map<HouseView[K], number>();
  for (const h of houses) counts.set(h[key], (counts.get(h[key]) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** "House 3" when the farm has House 1 and House 2: the next number free. */
export function nextHouseName(houses: Pick<HouseView, "name">[]) {
  const taken = new Set(houses.map((h) => h.name.trim().toLowerCase()));
  let n = houses.length + 1;
  while (taken.has(`house ${n}`)) n += 1;
  return `House ${n}`;
}

const SYSTEM_DETAIL: Record<HouseInput["system"], string> = {
  "deep-litter": "On the floor, on wood shavings or rice husk",
  slatted: "On a raised floor of slats",
  cage: "In battery cages",
};
const systemOptions: Option<HouseInput["system"]>[] = HOUSE_SYSTEMS.map((s) => ({
  value: s,
  title: SYSTEM_LABELS[s],
  detail: SYSTEM_DETAIL[s],
}));
const ventilationOptions: Option<HouseInput["ventilation"]>[] = HOUSE_VENTILATION.map((v) => ({
  value: v,
  title: VENTILATION_LABELS[v],
}));
const statusOptions: Option<HouseInput["status"]>[] = HOUSE_STATUSES.map((s) => ({
  value: s,
  title: STATUS_LABELS[s],
  detail: s === "active" ? "Batches can go in" : "A batch going in asks to be sure first",
}));

/** How many birds a floor area holds at the farm's density, one tap to use it. */
function AreaSuggestion({
  area,
  density,
  capacity,
  onUse,
}: {
  area: number | null;
  density: number;
  capacity: number;
  onUse: (n: number) => void;
}) {
  const suggestion = suggestedCapacity(area, density);
  if (suggestion === null || suggestion === capacity) return null;
  return (
    <button
      type="button"
      onClick={() => onUse(suggestion)}
      className="focus-ring flex w-full items-center gap-2 rounded-xl bg-brand-subtle px-3 py-2.5 text-left text-sm text-brand-fg"
    >
      <Sparkles className="size-4 shrink-0" aria-hidden />
      <span>
        At {density} birds/m², {count(area ?? 0)} m² holds about <strong className="num">{count(suggestion)}</strong>.{" "}
        <span className="underline">Use it</span>
      </span>
    </button>
  );
}

function FloorArea({ value, onChange }: { value: number | null; onChange: (n: number | null) => void }) {
  return (
    <Field id="floorAreaSqm" label="Floor area (m²)" hint="Optional">
      {(a11y) => <DecimalInput {...a11y} className="num" placeholder="120" value={value} onValueChange={onChange} />}
    </Field>
  );
}

type Step = "name" | "capacity" | "system";

/**
 * Adds a house in three questions (docs/flows.md, "Settings and account"): its name (the next
 * number free, a tap), how many birds it holds, and how they're kept (usually as the farm's other
 * houses), with the sentence to confirm. Ventilation, the floor area and notes are "More detail".
 * Added from a pick step (`quick`), it asks only the name (not at all when typed there) and how
 * many birds it holds; how they're kept is the farm's usual, changed on the house later.
 */
export function AddHouseFlow({
  houses,
  density,
  prefill = {},
  quick = false,
  onClose,
  onSaved,
}: {
  houses: HouseView[];
  density: number;
  /** The name typed in a pick step, and the farm it's for while every farm is in view. */
  prefill?: Prefill;
  /** Only the name and the size: added in the middle of something else. */
  quick?: boolean;
  onClose: () => void;
  onSaved: (message: string, house: HouseView & Queued) => void;
}) {
  // One id and one request for this house: sent again (back online, a second tap), it's one.
  const [id] = React.useState(newObjectId);
  const [requestId] = useRequestId();
  const usualSystem = mostOf(houses, "system");
  const usualCapacity = houses.at(-1)?.capacity ?? null;
  const suggestedName = nextHouseName(houses);
  const [v, setV] = React.useState<HouseInput>({
    name: typeof prefill.name === "string" ? prefill.name : "",
    capacity: usualCapacity ?? 0,
    floorAreaSqm: null,
    system: usualSystem ?? "deep-litter",
    ventilation: mostOf(houses, "ventilation") ?? "open-sided",
    status: "active",
    notes: "",
  });
  const [chose, setChose] = React.useState(false);
  const [tried, setTried] = React.useState(false);
  const [askName, setAskName] = React.useState(() => !!validateHouse(v).name);
  const ORDER: readonly Step[] = [
    ...(askName ? (["name"] as const) : []),
    "capacity",
    ...(quick ? [] : (["system"] as const)),
  ];
  const flow = useFlow(ORDER);
  const last = ORDER.at(-1);
  const action = useAction();
  const set = <K extends keyof HouseInput>(k: K, value: HouseInput[K]) => {
    action.clear();
    setV((d) => ({ ...d, [k]: value }));
  };
  const errors = validateHouse(v);
  const name = tidyName(v.name);
  const blocker = flow.at === "name" ? errors.name : flow.at === "capacity" ? errors.capacity : undefined;
  const detailError = errors.floorAreaSqm ?? errors.notes;

  const next = () => {
    setTried(true);
    if (blocker) return;
    setTried(false);
    flow.next();
  };
  const save = () => {
    setTried(true);
    if (detailError || (quick && errors.capacity)) return;
    void action.run(
      async (): Promise<HouseView & Queued> => {
        // With no signal it's kept on the phone under the id made here, so whatever asked for it
        // can use it now and be kept after it (docs/flows.md, "Added offline, used offline").
        const sent = await sendOrKeep<HouseView>(
          "/api/houses",
          { ...v, name, id },
          {
            requestId,
            label: `New house: ${name}`,
            adds: { kind: "house", name },
            ...(typeof prefill.farm === "string" && { farm: prefill.farm }),
          },
        ).catch((e) => {
          // A name already used is said on the name's own question.
          if ((e as { field?: string }).field === "name") {
            setAskName(true);
            flow.go("name");
          }
          throw e;
        });
        return sent.queued
          ? { ...v, name, id, version: 0, occupied: 0, batchCount: 0, queued: requestId }
          : sent.result;
      },
      {
        onSuccess: (house) =>
          onSaved(
            house.queued ? `${name} is saved on this phone. It's sent when the signal is back.` : `${name} added.`,
            house,
          ),
      },
    );
  };

  const sentence = `Add ${name || "the house"}, holding ${count(v.capacity)} birds on ${SYSTEM_LABELS[
    v.system
  ].toLowerCase()}, ${v.ventilation === "closed" ? "closed with fans" : "open-sided"}.`;

  const confirming = (flow.at === "system" && chose) || (quick && flow.at === "capacity");
  const problem = action.failure?.message ?? (tried ? (blocker ?? detailError) : undefined);
  return (
    <FlowSheet
      title="Add a house"
      help={<HelpLink screen="sheet:house" />}
      onClose={() => !action.busy && onClose()}
      index={flow.index}
      count={ORDER.length}
      step={flow.at}
      order={ORDER}
      bar={
        <FlowBar
          onBack={flow.back}
          busy={action.busy}
          problem={problem}
          primary={
            !confirming && flow.at !== last
              ? nextAction(next)
              : confirming
                ? { label: `Add ${name}`, onClick: save, loading: action.busy, icon: <Plus /> }
                : null
          }
        />
      }
    >
      {flow.at === "name" && (
        <Question title="What do you call this house?" hint="A house is one building (pen) where birds live.">
          <div className="space-y-3">
            <TextStep
              id="house-name"
              label="The house's name"
              value={v.name}
              onChange={(n) => set("name", n)}
              onDone={next}
              placeholder={suggestedName}
              maxLength={40}
              autoComplete="off"
              invalid={tried && !!errors.name}
            />
            {!v.name.trim() && (
              <button
                type="button"
                onClick={() => {
                  set("name", suggestedName);
                  setTried(false);
                }}
                className="focus-ring inline-flex min-h-12 items-center rounded-2xl border border-line-strong bg-surface px-4 text-base font-semibold text-fg hover:bg-brand-subtle"
              >
                {suggestedName}
              </button>
            )}
          </div>
        </Question>
      )}
      {flow.at === "capacity" && (
        <Question title={`How many birds does ${name} hold?`} hint="A guess is fine. You can change it later.">
          <div className="space-y-5">
            <CountStep
              id="capacity"
              label="Birds it holds"
              unit="birds"
              value={v.capacity}
              onChange={(n) => set("capacity", n)}
              min={0}
              quick={[...new Set([...(usualCapacity ? [usualCapacity] : []), 500, 1000, 2000, 5000])]}
              invalid={tried && !!errors.capacity}
            />
            {quick && (
              <ConfirmSentence>{`Add ${name || "the house"}, holding ${count(v.capacity)} birds.`}</ConfirmSentence>
            )}
          </div>
        </Question>
      )}
      {flow.at === "system" && (
        <Question title="How are the birds kept?">
          <div className="space-y-5">
            <ChoiceStep
              options={systemOptions}
              value={chose ? v.system : null}
              usual={usualSystem}
              onChoose={(s) => {
                set("system", s);
                setChose(true);
              }}
            />
            {confirming && (
              <>
                <ConfirmSentence>{sentence}</ConfirmSentence>
                <MoreDetail>
                  <fieldset className="space-y-2">
                    <legend className="mb-1.5 text-base font-semibold text-fg">Ventilation</legend>
                    <ChoiceStep
                      options={ventilationOptions}
                      value={v.ventilation}
                      onChoose={(x) => set("ventilation", x)}
                    />
                  </fieldset>
                  <FloorArea value={v.floorAreaSqm} onChange={(n) => set("floorAreaSqm", n)} />
                  <AreaSuggestion
                    area={v.floorAreaSqm}
                    density={density}
                    capacity={v.capacity}
                    onUse={(n) => set("capacity", n)}
                  />
                  <Field id="house-notes" label="Notes" hint="Optional: drinkers, feeders, anything to remember.">
                    {(a11y) => (
                      <Textarea
                        {...a11y}
                        rows={2}
                        maxLength={500}
                        value={v.notes}
                        onChange={(e) => set("notes", e.target.value)}
                      />
                    )}
                  </Field>
                </MoreDetail>
              </>
            )}
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}

type HouseField = "name" | "capacity" | "system" | "ventilation" | "status" | "notes";

const valuesOf = (h: HouseView): HouseInput => ({
  name: h.name,
  capacity: h.capacity,
  floorAreaSqm: h.floorAreaSqm,
  system: h.system,
  ventilation: h.ventilation,
  status: h.status,
  notes: h.notes,
});

/**
 * A house already added, as its answers: a tap on one asks that question again and saves it. A
 * house can be deleted here (the server refuses one that has held batches: retire it instead).
 */
export function HouseAnswers({
  house,
  density,
  onClose,
  onSaved,
  onDelete,
}: {
  house: HouseView;
  density: number;
  onClose: () => void;
  onSaved: (message: string) => void;
  onDelete: () => void;
}) {
  const [asking, setAsking] = React.useState<HouseField | null>(null);
  const [draft, setDraft] = React.useState<HouseInput>(() => valuesOf(house));
  const [tried, setTried] = React.useState(false);
  const action = useAction();
  const errors = validateHouse(draft);

  const ask = (field: HouseField) => {
    action.clear();
    setTried(false);
    setDraft(valuesOf(house));
    setAsking(field);
  };
  const send = (values: HouseInput) =>
    void action.run(
      // Changed from the version it opened at: with no signal it's kept on the phone.
      () =>
        changeOrKeep(
          `/api/houses/${house.id}`,
          { ...values, name: tidyName(values.name) },
          { label: tidyName(values.name), version: house.version },
        ),
      {
        onSuccess: (sent) =>
          onSaved(sent.queued ? `${tidyName(values.name)}: ${KEPT_ON_PHONE}` : `${tidyName(values.name)} saved.`),
      },
    );
  const save = () => {
    setTried(true);
    if (asking && (errors[asking] || (asking === "capacity" && errors.floorAreaSqm))) return;
    send(draft);
  };
  const set = <K extends keyof HouseInput>(k: K, value: HouseInput[K]) => {
    action.clear();
    setDraft((d) => ({ ...d, [k]: value }));
  };
  /** A choice saves as it's tapped. */
  const choose = <K extends "system" | "ventilation" | "status">(k: K, value: HouseInput[K]) => {
    set(k, value);
    send({ ...draft, [k]: value });
  };

  if (asking) {
    const card = {
      onClose,
      onBack: () => setAsking(null),
      busy: action.busy,
      problem:
        action.failure?.message ??
        (tried ? (errors[asking] ?? (asking === "capacity" ? errors.floorAreaSqm : undefined)) : undefined),
      save: { label: "Save", onClick: save, loading: action.busy },
    };
    switch (asking) {
      case "name":
        return (
          <QuestionSheet {...card} title="Rename the house" question="What do you call this house?">
            <TextStep
              id="house-name"
              label="The house's name"
              value={draft.name}
              onChange={(n) => set("name", n)}
              onDone={save}
              maxLength={40}
              autoComplete="off"
              invalid={tried && !!errors.name}
            />
          </QuestionSheet>
        );
      case "capacity":
        return (
          <QuestionSheet
            {...card}
            title="Change how many it holds"
            question={`How many birds does ${house.name} hold?`}
          >
            <div className="space-y-4">
              <CountStep
                id="capacity"
                label="Birds it holds"
                unit="birds"
                value={draft.capacity}
                min={0}
                onChange={(n) => set("capacity", n)}
                invalid={tried && !!errors.capacity}
              />
              <FloorArea value={draft.floorAreaSqm} onChange={(n) => set("floorAreaSqm", n)} />
              <AreaSuggestion
                area={draft.floorAreaSqm}
                density={density}
                capacity={draft.capacity}
                onUse={(n) => set("capacity", n)}
              />
            </div>
          </QuestionSheet>
        );
      case "system":
        return (
          <QuestionSheet {...card} save={null} title="Change how birds are kept" question="How are the birds kept?">
            <ChoiceStep options={systemOptions} value={draft.system} onChoose={(s) => choose("system", s)} />
          </QuestionSheet>
        );
      case "ventilation":
        return (
          <QuestionSheet
            {...card}
            save={null}
            title="Change the ventilation"
            question={`Is ${house.name} open-sided or closed?`}
          >
            <ChoiceStep
              options={ventilationOptions}
              value={draft.ventilation}
              onChoose={(x) => choose("ventilation", x)}
            />
          </QuestionSheet>
        );
      case "status":
        return (
          <QuestionSheet {...card} save={null} title="Change whether it's in use" question={`Is ${house.name} in use?`}>
            <ChoiceStep options={statusOptions} value={draft.status} onChoose={(s) => choose("status", s)} />
          </QuestionSheet>
        );
      case "notes":
        return (
          <QuestionSheet
            {...card}
            title="Change the notes"
            question={`Anything to remember about ${house.name}?`}
            hint="Drinkers, feeders, repairs. Leave it empty to take the notes off."
          >
            <label htmlFor="house-notes" className="sr-only">
              Notes
            </label>
            <Textarea
              id="house-notes"
              rows={3}
              maxLength={500}
              autoFocus
              value={draft.notes}
              onChange={(e) => set("notes", e.target.value)}
              className="text-lg sm:text-lg"
            />
          </QuestionSheet>
        );
    }
  }

  return (
    <FlowSheet
      title={house.name}
      onClose={() => !action.busy && onClose()}
      step="answers"
      order={["answers"]}
      bar={
        <Button changes variant="secondary" size="lg" fullWidth className="text-danger-fg" onClick={onDelete}>
          <Trash2 /> Delete this house
        </Button>
      }
    >
      <Answers>
        <AnswerRow label="Name" value={house.name} onChange={() => ask("name")} />
        <AnswerRow
          label="Holds"
          value={`${count(house.capacity)} birds`}
          hint={house.floorAreaSqm ? `${count(house.floorAreaSqm)} m²` : undefined}
          onChange={() => ask("capacity")}
        />
        <AnswerRow label="Birds kept on" value={SYSTEM_LABELS[house.system]} onChange={() => ask("system")} />
        <AnswerRow
          label="Ventilation"
          value={VENTILATION_LABELS[house.ventilation]}
          onChange={() => ask("ventilation")}
        />
        <AnswerRow
          label="In use"
          value={STATUS_LABELS[house.status]}
          hint={house.status === "active" ? undefined : "A batch going in asks to be sure first."}
          onChange={() => ask("status")}
        />
        <AnswerRow label="Notes" value={house.notes} empty="None" onChange={() => ask("notes")} />
      </Answers>
    </FlowSheet>
  );
}
