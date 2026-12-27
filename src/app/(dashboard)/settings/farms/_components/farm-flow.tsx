"use client";

import * as React from "react";
import { MapPin, Plus, Warehouse } from "lucide-react";

import {
  AnswerRow,
  Answers,
  ConfirmSentence,
  FlowBar,
  FlowSheet,
  MoreDetail,
  nextAction,
  PickStep,
  Question,
  QuestionSheet,
  TextStep,
  useFlow,
} from "@/components/flow";
import { HelpLink } from "@/components/help/help-link";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { apiRequest } from "@/lib/auth/client";
import { KEPT_ON_PHONE, changeOrKeep } from "@/lib/offline/change";
import type { FarmView } from "@/lib/farms/manage";
import { DEFAULT_LOG_TIME, type FarmInput, LOG_TIMES, tidy, validateFarm } from "@/lib/farms/rules";
import { statesOf } from "@/lib/regions";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";

/** "07:00" → "7am", "09:30" → "9:30am", "12:00" → "12 noon". */
export function timeWords(time: string) {
  const [h, m] = time.split(":").map(Number);
  if (h === 12 && m === 0) return "12 noon";
  return `${h > 12 ? h - 12 : h}${m ? `:${String(m).padStart(2, "0")}` : ""}${h >= 12 ? "pm" : "am"}`;
}

/** The state most of the business's farms are in: a new one is usually there too. */
export function usualState(farms: Pick<FarmView, "state">[]) {
  const counts = new Map<string, number>();
  for (const f of farms) if (f.state) counts.set(f.state, (counts.get(f.state) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

const stateOptions = (current: string) =>
  [...new Set([...(current && !statesOf().includes(current) ? [current] : []), ...statesOf()])].map((s) => ({
    id: s,
    title: s,
  }));

/** The farm's daily log time, as big choices: every half hour from 5am to noon. */
function LogTimes({ value, onChange }: { value: string; onChange: (time: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Daily log by" className="grid grid-cols-3 gap-2 sm:grid-cols-5">
      {LOG_TIMES.map((t) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={value === t}
          onClick={() => onChange(t)}
          className={cn(
            "focus-ring num min-h-12 rounded-xl border px-2 text-base font-semibold transition-colors",
            value === t ? "border-brand bg-brand-subtle text-brand-fg" : "border-line-strong bg-surface text-fg",
          )}
        >
          {timeWords(t)}
        </button>
      ))}
    </div>
  );
}

type Step = "name" | "state" | "address";
const ORDER: readonly Step[] = ["name", "state", "address"];

/**
 * Adds a farm in three questions (docs/flows.md, "Settings and account"): its name, the state it's
 * in (usually where the others are), and where it is, with the sentence to confirm. The time its
 * day should be logged by is "More detail" (7am to start with).
 */
export function AddFarmFlow({
  farms,
  onClose,
  onSaved,
}: {
  farms: FarmView[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const usual = usualState(farms);
  const [v, setV] = React.useState<Required<FarmInput>>({
    name: "",
    state: usual ?? "",
    address: "",
    logTime: DEFAULT_LOG_TIME,
  });
  const [tried, setTried] = React.useState(false);
  const flow = useFlow(ORDER);
  const action = useAction();
  const set = <K extends keyof FarmInput>(k: K, value: FarmInput[K]) => {
    action.clear();
    setV((d) => ({ ...d, [k]: value }));
  };
  const errors = validateFarm(v);
  const name = tidy(v.name);
  const blocker = flow.at === "name" ? errors.name : flow.at === "state" ? errors.state : errors.address;

  const next = () => {
    setTried(true);
    if (blocker) return;
    setTried(false);
    flow.next();
  };
  const save = () =>
    void action.run(
      () =>
        apiRequest("/api/farms", "POST", { ...v, name }).catch((e) => {
          // A name already used is said on the name's own question.
          if ((e as { field?: string }).field === "name") flow.go("name");
          throw e;
        }),
      {
        onSuccess: () => onSaved(`${name} added.`),
      },
    );

  const sentence = [
    `Add ${name || "the farm"}${v.state ? `, in ${v.state}` : ""}${v.address.trim() ? `, at ${v.address.trim()}` : ""}.`,
    `Its day is logged by ${timeWords(v.logTime)}.`,
  ].join(" ");

  const problem = action.failure?.message ?? (tried ? blocker : undefined);
  return (
    <FlowSheet
      title="Add a farm"
      help={<HelpLink screen="sheet:farm" />}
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
            flow.at === "address"
              ? { label: `Add ${name}`, onClick: save, loading: action.busy, icon: <Plus /> }
              : nextAction(next)
          }
        />
      }
    >
      {flow.at === "name" && (
        <Question title="What's the farm called?" hint="Another place you keep birds: South site, Ibadan farm.">
          <TextStep
            id="farm-name"
            label="The farm's name"
            value={v.name}
            onChange={(n) => set("name", n)}
            onDone={next}
            placeholder="South site"
            maxLength={60}
            autoComplete="off"
            invalid={tried && !!errors.name}
          />
        </Question>
      )}
      {flow.at === "state" && (
        <Question title={`Which state is ${name} in?`}>
          <PickStep
            label="Search the states"
            options={stateOptions(v.state)}
            value={v.state || null}
            usual={usual}
            onPick={(s) => {
              set("state", s);
              flow.go("address");
            }}
          />
        </Question>
      )}
      {flow.at === "address" && (
        <Question
          title="Where is it?"
          hint="The address or a landmark near it, so your team and buyers can find it. You can leave this empty."
        >
          <div className="space-y-5">
            <label htmlFor="farm-address" className="sr-only">
              Address or landmark
            </label>
            <Textarea
              id="farm-address"
              rows={2}
              maxLength={200}
              autoComplete="street-address"
              value={v.address}
              onChange={(e) => set("address", e.target.value)}
              className="text-lg sm:text-lg"
            />
            <ConfirmSentence>{sentence}</ConfirmSentence>
            <MoreDetail>
              <div className="space-y-2">
                <p className="text-base font-semibold text-fg">Daily log by</p>
                <p className="text-sm text-fg-muted">
                  If a house isn&apos;t logged by then, whoever logs it gets a reminder on their phone.
                </p>
                <LogTimes value={v.logTime} onChange={(t) => set("logTime", t)} />
              </div>
            </MoreDetail>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}

type Field = "name" | "state" | "address" | "logTime";

/**
 * A farm already added, as its answers: a tap on one asks that question again and saves it. A
 * working farm can be closed from here, a closed one opened again.
 */
export function FarmAnswers({
  farm,
  onClose,
  onSaved,
  onCloseFarm,
}: {
  farm: FarmView;
  onClose: () => void;
  onSaved: (message: string) => void;
  /** Asks to close it (a confirm, then the server says if it still has birds). */
  onCloseFarm: () => void;
}) {
  const [asking, setAsking] = React.useState<Field | null>(null);
  const [draft, setDraft] = React.useState<Required<FarmInput>>(() => valuesOf(farm));
  const [tried, setTried] = React.useState(false);
  const action = useAction();

  const ask = (field: Field) => {
    action.clear();
    setTried(false);
    setDraft(valuesOf(farm));
    setAsking(field);
  };
  const errors = validateFarm(draft);
  const save = () => {
    setTried(true);
    if (asking && errors[asking]) return;
    const name = tidy(draft.name);
    void action.run(() => changeOrKeep(`/api/farms/${farm.id}`, { ...draft, name }, { label: name, farm: null }), {
      onSuccess: (sent) => onSaved(sent.queued ? `${name}: ${KEPT_ON_PHONE}` : `${name} saved.`),
    });
  };
  const reopen = () =>
    void action.run(() => apiRequest(`/api/farms/${farm.id}/reopen`, "POST"), {
      onSuccess: () => onSaved(`${farm.name} is open again.`),
    });

  if (asking) {
    const card = {
      onClose,
      onBack: () => setAsking(null),
      busy: action.busy,
      problem: action.failure?.message ?? (tried ? errors[asking] : undefined),
      save: { label: "Save", onClick: save, loading: action.busy },
    };
    const set = (k: Field, value: string) => {
      action.clear();
      setDraft((d) => ({ ...d, [k]: value }));
    };
    if (asking === "name")
      return (
        <QuestionSheet {...card} title="Rename the farm" question="What's the farm called?">
          <TextStep
            id="farm-name"
            label="The farm's name"
            value={draft.name}
            onChange={(n) => set("name", n)}
            onDone={save}
            maxLength={60}
            autoComplete="off"
            invalid={tried && !!errors.name}
          />
        </QuestionSheet>
      );
    if (asking === "state")
      return (
        <QuestionSheet {...card} title="Change the state" question={`Which state is ${farm.name} in?`} save={null}>
          <PickStep
            label="Search the states"
            options={stateOptions(draft.state)}
            value={draft.state || null}
            onPick={(s) => {
              setDraft((d) => ({ ...d, state: s }));
              void action.run(
                () => changeOrKeep(`/api/farms/${farm.id}`, { ...draft, state: s }, { label: farm.name, farm: null }),
                {
                  onSuccess: (sent) => onSaved(sent.queued ? `${farm.name}: ${KEPT_ON_PHONE}` : `${farm.name} saved.`),
                },
              );
            }}
          />
        </QuestionSheet>
      );
    if (asking === "address")
      return (
        <QuestionSheet
          {...card}
          title="Change the address"
          question={`Where is ${farm.name}?`}
          hint="The address or a landmark near it. Leave it empty to take it off."
        >
          <label htmlFor="farm-address" className="sr-only">
            Address or landmark
          </label>
          <Textarea
            id="farm-address"
            rows={3}
            maxLength={200}
            autoFocus
            value={draft.address}
            onChange={(e) => set("address", e.target.value)}
            className="text-lg sm:text-lg"
          />
        </QuestionSheet>
      );
    return (
      <QuestionSheet
        {...card}
        title="Change the log time"
        question={`When should ${farm.name}'s day be logged by?`}
        hint="If a house isn't logged by then, whoever logs it gets a reminder on their phone."
      >
        <LogTimes value={draft.logTime} onChange={(t) => set("logTime", t)} />
      </QuestionSheet>
    );
  }

  const closed = farm.status === "closed";
  return (
    <FlowSheet
      title={farm.name}
      onClose={() => !action.busy && onClose()}
      step="answers"
      order={["answers"]}
      bar={
        <div className="space-y-2">
          {action.failure && (
            <p role="alert" className="rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-fg">
              {action.failure.message}
            </p>
          )}
          {closed ? (
            <Button changes size="lg" fullWidth loading={action.busy} onClick={reopen}>
              Open {farm.name} again
            </Button>
          ) : (
            <Button changes variant="secondary" size="lg" fullWidth className="text-danger-fg" onClick={onCloseFarm}>
              Close this farm
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        <Answers>
          <AnswerRow label="Name" value={farm.name} onChange={() => ask("name")} />
          <AnswerRow label="State" value={farm.state} onChange={() => ask("state")} />
          <AnswerRow label="Address or landmark" value={farm.address} onChange={() => ask("address")} />
          <AnswerRow
            label="Daily log by"
            value={timeWords(farm.logTime)}
            hint="Whoever logs a house gets a reminder if it isn't done by then."
            onChange={() => ask("logTime")}
          />
        </Answers>
        {closed && (
          <p className="flex items-start gap-2 rounded-xl bg-surface-subtle px-3 py-2.5 text-sm text-fg-muted">
            <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
            This farm is closed. Its history stays, but it isn&apos;t in the farm switcher. Open it again to use it.
          </p>
        )}
        {!closed && farm.houses === 0 && (
          <p className="flex items-start gap-2 rounded-xl bg-brand-subtle px-3 py-2.5 text-sm text-brand-fg">
            <Warehouse className="mt-0.5 size-4 shrink-0" aria-hidden />
            No houses yet. Add them from &ldquo;Houses on {farm.name}&rdquo;.
          </p>
        )}
      </div>
    </FlowSheet>
  );
}

const valuesOf = (farm: FarmView): Required<FarmInput> => ({
  name: farm.name,
  state: farm.state,
  address: farm.address,
  logTime: farm.logTime || DEFAULT_LOG_TIME,
});
