"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";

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
  PickStep,
  Question,
  QuestionSheet,
  TextStep,
  useFlow,
} from "@/components/flow";
import { Field } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/input";
import { savedOnPhone } from "@/lib/flows/words";
import { newObjectId } from "@/lib/offline/object-id";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import {
  INCUBATOR_ROLE_LABELS,
  INCUBATOR_ROLES,
  INCUBATOR_STATUS_LABELS,
  INCUBATOR_STATUSES,
  type IncubatorInput,
  type IncubatorRole,
  validateIncubator,
} from "@/lib/hatchery/rules";
import type { IncubatorView } from "@/lib/hatchery/service";
import { tidyName } from "@/lib/houses/rules";
import { useAction } from "@/lib/use-action";

type Equipment = { id: string; name: string }[];
const count = (n: number) => n.toLocaleString("en-NG");

const ROLE_DETAIL: Record<IncubatorRole, string> = {
  both: "Eggs stay in it all 21 days",
  setter: "The first 18 days, then they move to a hatcher",
  hatcher: "The last 3 days, until they hatch",
};
const roleOptions: Option<IncubatorRole>[] = INCUBATOR_ROLES.map((r) => ({
  value: r,
  title: INCUBATOR_ROLE_LABELS[r],
  detail: ROLE_DETAIL[r],
}));
const statusOptions: Option<IncubatorInput["status"]>[] = INCUBATOR_STATUSES.map((s) => ({
  value: s,
  title: INCUBATOR_STATUS_LABELS[s],
  detail: s === "active" ? "Eggs can be set in it" : "Kept for its history; nothing new is set in it",
}));

/** "Incubator 3" when there are two: the next number free. */
export function nextIncubatorName(incubators: Pick<IncubatorView, "name">[]) {
  const taken = new Set(incubators.map((i) => i.name.trim().toLowerCase()));
  let n = incubators.length + 1;
  while (taken.has(`incubator ${n}`)) n += 1;
  return `Incubator ${n}`;
}

function EquipmentChoice({
  equipment,
  value,
  onChange,
}: {
  equipment: Equipment;
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  return (
    <Field
      id="assetId"
      label="The equipment it is"
      hint={
        equipment.length
          ? "Links it to what it cost, which spreads over the years it lasts."
          : "Buy it through Spend money as equipment (Incubator) to spread its cost over its life."
      }
    >
      {(a11y) => (
        <Select {...a11y} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">Not linked</option>
          {equipment.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

type Step = "name" | "capacity" | "role";
const ORDER: readonly Step[] = ["name", "capacity", "role"];

/**
 * Adds an incubator in three questions (docs/flows.md, "Settings and account"): its name (the next
 * number free, a tap), how many eggs it holds, and what it does (sets and hatches, usually), with
 * the sentence to confirm. The equipment it is and notes are "More detail".
 */
export function AddIncubatorFlow({
  incubators,
  equipment,
  onClose,
  onSaved,
}: {
  incubators: IncubatorView[];
  equipment: Equipment;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const suggested = nextIncubatorName(incubators);
  const last = incubators.at(-1)?.capacity ?? null;
  const [v, setV] = React.useState<IncubatorInput>({
    name: "",
    capacity: last ?? 0,
    role: "both",
    assetId: equipment.length === 1 ? equipment[0].id : null,
    status: "active",
    notes: "",
  });
  const [chose, setChose] = React.useState(false);
  const [tried, setTried] = React.useState(false);
  const flow = useFlow(ORDER);
  const [requestId] = useRequestId();
  const action = useAction();
  const set = <K extends keyof IncubatorInput>(k: K, value: IncubatorInput[K]) => {
    action.clear();
    setV((d) => ({ ...d, [k]: value }));
  };
  const errors = validateIncubator(v);
  const name = tidyName(v.name);
  const blocker = flow.at === "name" ? errors.name : flow.at === "capacity" ? errors.capacity : errors.notes;
  const next = () => {
    setTried(true);
    if (blocker) return;
    setTried(false);
    flow.next();
  };
  const save = () => {
    setTried(true);
    if (blocker) return;
    void action.run(
      () =>
        sendOrKeep("/api/incubators", { ...v, name }, { requestId, label: `${name} added` }).catch((e) => {
          // A name already used is said on the name's own question.
          if ((e as { field?: string }).field === "name") flow.go("name");
          throw e;
        }),
      {
        onSuccess: (sent) => onSaved(sent.queued ? savedOnPhone(`${name} added`) : `${name} added.`),
      },
    );
  };
  const asset = equipment.find((e) => e.id === v.assetId);
  const sentence = `Add ${name || "the incubator"}, holding ${count(v.capacity)} eggs: ${INCUBATOR_ROLE_LABELS[v.role]
    .split(" (")[0]
    .toLowerCase()}${asset ? `, the ${asset.name} bought` : ""}.`;

  return (
    <FlowSheet
      title="Add an incubator"
      onClose={() => !action.busy && onClose()}
      index={flow.index}
      count={ORDER.length}
      step={flow.at}
      order={ORDER}
      bar={
        <FlowBar
          onBack={flow.back}
          busy={action.busy}
          problem={action.failure?.message ?? (tried ? blocker : undefined)}
          primary={
            flow.at !== "role"
              ? nextAction(next)
              : chose
                ? { label: `Add ${name}`, onClick: save, loading: action.busy, icon: <Plus /> }
                : null
          }
        />
      }
    >
      {flow.at === "name" && (
        <Question title="What do you call this incubator?">
          <div className="space-y-3">
            <TextStep
              id="incubator-name"
              label="The incubator's name"
              value={v.name}
              onChange={(n) => set("name", n)}
              onDone={next}
              placeholder={suggested}
              maxLength={40}
              autoComplete="off"
              invalid={tried && !!errors.name}
            />
            {!v.name.trim() && (
              <button
                type="button"
                onClick={() => {
                  set("name", suggested);
                  setTried(false);
                }}
                className="focus-ring inline-flex min-h-12 items-center rounded-2xl border border-line-strong bg-surface px-4 text-base font-semibold text-fg hover:bg-brand-subtle"
              >
                {suggested}
              </button>
            )}
          </div>
        </Question>
      )}
      {flow.at === "capacity" && (
        <Question title={`How many eggs does ${name} hold?`} hint="As the maker says, or count the trays.">
          <CountStep
            id="capacity"
            label="Eggs it holds"
            unit="eggs"
            min={0}
            value={v.capacity}
            onChange={(n) => set("capacity", n)}
            quick={[...new Set([...(last ? [last] : []), 264, 528, 1056, 2112])]}
            invalid={tried && !!errors.capacity}
          />
        </Question>
      )}
      {flow.at === "role" && (
        <Question title="What does it do?">
          <div className="space-y-5">
            <ChoiceStep
              options={roleOptions}
              value={chose ? v.role : null}
              usual="both"
              onChoose={(r) => {
                set("role", r);
                setChose(true);
              }}
            />
            {chose && (
              <>
                <ConfirmSentence>{sentence}</ConfirmSentence>
                <MoreDetail>
                  <EquipmentChoice equipment={equipment} value={v.assetId} onChange={(id) => set("assetId", id)} />
                  <Field id="incubator-notes" label="Notes" hint="Optional: make, trays, anything to remember.">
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

type IncubatorField = "name" | "capacity" | "role" | "assetId" | "status" | "notes";

const valuesOf = (i: IncubatorView): IncubatorInput => ({
  name: i.name,
  capacity: i.capacity,
  role: i.role,
  assetId: i.assetId,
  status: i.status,
  notes: i.notes,
});

/** An incubator already added, as its answers: a tap on one asks that question again and saves it. */
export function IncubatorAnswers({
  incubator,
  equipment,
  onClose,
  onSaved,
  onDelete,
}: {
  incubator: IncubatorView;
  equipment: Equipment;
  onClose: () => void;
  onSaved: (message: string) => void;
  onDelete: () => void;
}) {
  const [asking, setAsking] = React.useState<IncubatorField | null>(null);
  const [draft, setDraft] = React.useState(() => valuesOf(incubator));
  const [tried, setTried] = React.useState(false);
  const action = useAction();
  const errors = validateIncubator(draft);

  const ask = (field: IncubatorField) => {
    action.clear();
    setTried(false);
    setDraft(valuesOf(incubator));
    setAsking(field);
  };
  const send = (values: IncubatorInput) =>
    void action.run(
      () =>
        sendOrKeep(
          `/api/incubators/${incubator.id}`,
          { ...values, name: tidyName(values.name) },
          {
            requestId: newObjectId(),
            label: `${tidyName(values.name)} changed`,
            method: "PATCH",
            version: incubator.version,
          },
        ),
      {
        onSuccess: (sent) =>
          onSaved(sent.queued ? savedOnPhone(`${tidyName(values.name)} changed`) : `${tidyName(values.name)} saved.`),
      },
    );
  const save = () => {
    setTried(true);
    if (asking && errors[asking]) return;
    send(draft);
  };
  const set = <K extends keyof IncubatorInput>(k: K, value: IncubatorInput[K]) => {
    action.clear();
    setDraft((d) => ({ ...d, [k]: value }));
  };
  const choose = <K extends "role" | "status" | "assetId">(k: K, value: IncubatorInput[K]) => {
    set(k, value);
    send({ ...draft, [k]: value });
  };

  if (asking) {
    const card = {
      onClose,
      onBack: () => setAsking(null),
      busy: action.busy,
      problem: action.failure?.message ?? (tried ? errors[asking] : undefined),
      save: { label: "Save", onClick: save, loading: action.busy },
    };
    switch (asking) {
      case "name":
        return (
          <QuestionSheet {...card} title="Rename the incubator" question="What do you call this incubator?">
            <TextStep
              id="incubator-name"
              label="The incubator's name"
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
            question={`How many eggs does ${incubator.name} hold?`}
          >
            <CountStep
              id="capacity"
              label="Eggs it holds"
              unit="eggs"
              min={0}
              value={draft.capacity}
              onChange={(n) => set("capacity", n)}
              invalid={tried && !!errors.capacity}
            />
          </QuestionSheet>
        );
      case "role":
        return (
          <QuestionSheet {...card} save={null} title="Change what it does" question="What does it do?">
            <ChoiceStep options={roleOptions} value={draft.role} onChoose={(r) => choose("role", r)} />
          </QuestionSheet>
        );
      case "assetId":
        return (
          <QuestionSheet
            {...card}
            save={null}
            title="Change the equipment"
            question={`Which equipment bought is ${incubator.name}?`}
            hint="Links it to what it cost, which spreads over the years it lasts."
          >
            <PickStep
              label="Search the equipment"
              options={[{ id: "", title: "Not linked" }, ...equipment.map((e) => ({ id: e.id, title: e.name }))]}
              value={draft.assetId ?? ""}
              onPick={(id) => choose("assetId", id || null)}
            />
          </QuestionSheet>
        );
      case "status":
        return (
          <QuestionSheet
            {...card}
            save={null}
            title="Change whether it's in use"
            question={`Is ${incubator.name} in use?`}
          >
            <ChoiceStep options={statusOptions} value={draft.status} onChoose={(s) => choose("status", s)} />
          </QuestionSheet>
        );
      case "notes":
        return (
          <QuestionSheet
            {...card}
            title="Change the notes"
            question={`Anything to remember about ${incubator.name}?`}
            hint="Make, trays, repairs. Leave it empty to take the notes off."
          >
            <label htmlFor="incubator-notes" className="sr-only">
              Notes
            </label>
            <Textarea
              id="incubator-notes"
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
      title={incubator.name}
      onClose={() => !action.busy && onClose()}
      step="answers"
      order={["answers"]}
      bar={
        <Button changes variant="secondary" size="lg" fullWidth className="text-danger-fg" onClick={onDelete}>
          <Trash2 /> Delete this incubator
        </Button>
      }
    >
      <Answers>
        <AnswerRow label="Name" value={incubator.name} onChange={() => ask("name")} />
        <AnswerRow label="Holds" value={`${count(incubator.capacity)} eggs`} onChange={() => ask("capacity")} />
        <AnswerRow label="What it does" value={INCUBATOR_ROLE_LABELS[incubator.role]} onChange={() => ask("role")} />
        <AnswerRow
          label="The equipment it is"
          value={incubator.assetName ?? ""}
          empty="Not linked"
          onChange={() => ask("assetId")}
        />
        <AnswerRow label="In use" value={INCUBATOR_STATUS_LABELS[incubator.status]} onChange={() => ask("status")} />
        <AnswerRow label="Notes" value={incubator.notes} empty="None" onChange={() => ask("notes")} />
      </Answers>
    </FlowSheet>
  );
}
