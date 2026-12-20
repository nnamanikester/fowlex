"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, Bird, Egg, Lightbulb, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Field } from "@/components/auth";
import { ConfirmDialog, EmptyState, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest } from "@/lib/auth/client";
import { formatRange } from "@/lib/dates";
import {
  CANDLING_FROM_DAY,
  type ClearsTo,
  fertility,
  HATCH_FROM_DAY,
  hatchDayOf,
  INCUBATION_DAYS,
  TRANSFER_FROM_DAY,
} from "@/lib/hatchery/rules";
import type { SetChoices, SettingView } from "@/lib/hatchery/settings";
import { trays } from "@/lib/logs/rules";
import { HatchSheet } from "./hatch-sheet";
import { formatNaira } from "@/lib/money";
import { useAction } from "@/lib/use-action";

const n = (x: number) => x.toLocaleString("en-NG");
const day = (d: string) =>
  new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${d}T00:00:00Z`),
  );

/**
 * The eggs in the incubators: each setting with its flock, incubator, how far through its 21 days
 * it is and its hatch day; and Set eggs, to put a breeder flock's day of eggs in.
 */
export function Settings({
  settings,
  choices,
  today,
  canLog,
  houses = [],
  canPlace = false,
  start,
}: {
  settings: SettingView[];
  choices: SetChoices;
  today: string;
  canLog: boolean;
  /** Houses to place hatched chicks in. */
  houses?: { id: string; name: string; inUse: boolean }[];
  /** Can place hatched chicks as a batch. */
  canPlace?: boolean;
  /** Opens Set eggs on this flock's day (a link from its daily log). */
  start?: { flockId?: string; collectedOn?: string } | null;
}) {
  const router = useRouter();
  const [setting, setSetting] = React.useState(start ?? null);
  const [removing, setRemoving] = React.useState<SettingView | null>(null);
  const [candling, setCandling] = React.useState<SettingView | null>(null);
  const [moving, setMoving] = React.useState<SettingView | null>(null);
  const [hatching, setHatching] = React.useState<SettingView | null>(null);
  const done = (message: string) => {
    setCandling(null);
    setMoving(null);
    setHatching(null);
    toast.success(message);
    router.refresh();
  };
  const running = settings.filter((s) => s.status === "incubating");

  return (
    <Panel
      title="In the incubators"
      description={
        running.length
          ? `${n(running.reduce((t, s) => t + s.eggs, 0))} eggs in ${running.length} setting${running.length === 1 ? "" : "s"}.`
          : "Eggs set from breeder flocks hatch 21 days later."
      }
      actions={
        canLog && running.length > 0 ? (
          <Button size="sm" onClick={() => setSetting({})}>
            <Plus /> Set eggs
          </Button>
        ) : undefined
      }
    >
      {running.length === 0 ? (
        <EmptyState
          icon={<Egg />}
          title="No eggs set"
          description="Set a breeder flock's eggs in an incubator. They leave the egg stock and hatch 21 days later."
          action={
            canLog ? (
              <Button size="sm" onClick={() => setSetting({})}>
                <Plus /> Set eggs
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul aria-label="Eggs in the incubators" className="divide-y divide-line">
          {running.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="min-w-0 flex-1 basis-full space-y-0.5 sm:basis-0">
                <p className="flex flex-wrap items-center gap-2 font-semibold text-fg-heading">
                  {s.number}
                  <Badge tone="info">
                    Day {Math.max(0, s.day)} of {INCUBATION_DAYS}
                  </Badge>
                  {s.fertility !== null && <Badge tone="success">{s.fertility}% fertile</Badge>}
                </p>
                <p className="num text-sm text-fg-muted">
                  {n(s.eggs)} eggs from {s.flockCode} in {s.transfer?.hatcherName ?? s.incubatorName} · hatch{" "}
                  {day(s.hatchOn)}
                  {s.eggsIn !== s.eggs ? ` · ${n(s.eggsIn)} still in` : ""}
                  {s.eggValueKobo ? ` · worth ${formatNaira(s.eggValueKobo)}` : ""}
                </p>
              </div>
              {canLog && s.day >= CANDLING_FROM_DAY && (
                <Button
                  changes
                  variant={s.candling ? "ghost" : "secondary"}
                  size="sm"
                  aria-label={`${s.candling ? "Candling of" : "Candle"} ${s.number}`}
                  onClick={() => setCandling(s)}
                >
                  <Lightbulb /> {s.candling ? "Candling" : "Candle"}
                </Button>
              )}
              {canLog && s.day >= TRANSFER_FROM_DAY && (
                <Button
                  changes
                  variant={s.transfer ? "ghost" : "secondary"}
                  size="sm"
                  aria-label={`${s.transfer ? "Move of" : "Move to hatcher"} ${s.number}`}
                  onClick={() => setMoving(s)}
                >
                  <ArrowRightLeft /> {s.transfer ? "Moved" : "Move to hatcher"}
                </Button>
              )}
              {canLog && s.day >= HATCH_FROM_DAY && (
                <Button size="sm" aria-label={`Hatch ${s.number}`} onClick={() => setHatching(s)}>
                  <Bird /> Hatch
                </Button>
              )}
              {canLog && s.day <= 0 && (
                <Button
                  changes
                  variant="ghost"
                  size="sm"
                  aria-label={`Take back ${s.number}`}
                  onClick={() => setRemoving(s)}
                >
                  <Trash2 /> Take back
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {setting && (
        <SetEggsSheet
          choices={choices}
          today={today}
          start={setting}
          onClose={() => setSetting(null)}
          onDone={(message) => {
            setSetting(null);
            toast.success(message);
            router.replace("/hatchery");
            router.refresh();
          }}
        />
      )}
      {hatching && (
        <HatchSheet
          setting={hatching}
          houses={houses}
          canPlace={canPlace}
          today={today}
          onClose={() => setHatching(null)}
          onDone={done}
        />
      )}
      {candling && <CandleSheet setting={candling} today={today} onClose={() => setCandling(null)} onDone={done} />}
      {moving && (
        <MoveSheet
          setting={moving}
          hatchers={choices.hatchers}
          today={today}
          onClose={() => setMoving(null)}
          onDone={done}
        />
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Take back ${removing?.number ?? "this setting"}?`}
        description="Its eggs go back into the egg stock, as if they were never set."
        confirmLabel="Take back"
        onConfirm={async () => {
          if (!removing) return;
          await apiRequest(`/api/hatchery/settings/${removing.id}`, "DELETE");
          setRemoving(null);
          toast.success(`${removing.number} taken back: its eggs are in stock again.`);
          router.refresh();
        }}
      />
    </Panel>
  );
}

function SetEggsSheet({
  choices,
  today,
  start,
  onClose,
  onDone,
}: {
  choices: SetChoices;
  today: string;
  start: { flockId?: string; collectedOn?: string };
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { flocks, incubators } = choices;
  const [flockId, setFlockId] = React.useState(
    flocks.some((f) => f.id === start.flockId) ? start.flockId! : (flocks[0]?.id ?? ""),
  );
  const flock = flocks.find((f) => f.id === flockId);
  const firstDay = (f = flock) =>
    f?.days.find((d) => d.date === start.collectedOn && d.left > 0) ?? f?.days.find((d) => d.left > 0);
  const [collectedOn, setCollectedOn] = React.useState(firstDay()?.date ?? "");
  const chosenDay = flock?.days.find((d) => d.date === collectedOn);
  const [eggs, setEggs] = React.useState(chosenDay ? String(chosenDay.left) : "");
  const [incubatorId, setIncubatorId] = React.useState(
    incubators.find((i) => i.room >= (chosenDay?.left ?? 1))?.id ?? incubators[0]?.id ?? "",
  );
  const incubator = incubators.find((i) => i.id === incubatorId);
  const count = Number(eggs || 0);
  const action = useAction();

  const pickFlock = (id: string) => {
    setFlockId(id);
    const d = firstDay(flocks.find((f) => f.id === id));
    setCollectedOn(d?.date ?? "");
    setEggs(d ? String(d.left) : "");
  };
  const pickDay = (date: string) => {
    setCollectedOn(date);
    const d = flock?.days.find((x) => x.date === date);
    setEggs(d ? String(d.left) : "");
  };

  const reason = !flocks.length
    ? "There's no breeder flock to set eggs from."
    : !incubators.length
      ? "Add an incubator first."
      : !collectedOn
        ? "Choose the day they were collected."
        : count < 1
          ? "Enter how many eggs."
          : "";

  const set = () =>
    void action.run(
      () =>
        apiRequest<SettingView>("/api/hatchery/settings", "POST", {
          flockId,
          incubatorId,
          collectedOn,
          setOn: today,
          eggs: count,
        }),
      {
        onSuccess: (s) =>
          onDone(`${s.number}: ${n(s.eggs)} eggs set in ${s.incubatorName}, hatching ${day(s.hatchOn)}.`),
      },
    );

  return (
    <Sheet
      open
      onClose={() => !action.busy && onClose()}
      title="Set eggs"
      subtitle="A breeder flock's eggs, into an incubator"
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          <Button
            size="lg"
            fullWidth
            loading={action.busy}
            disabled={!!reason}
            reason={reason || undefined}
            onClick={set}
          >
            Set {count > 0 ? `${n(count)} eggs` : "eggs"}
          </Button>
        </div>
      }
    >
      {!flocks.length ? (
        <EmptyState
          icon={<Egg />}
          title="No breeder flock"
          description="Only a breeder flock's eggs hatch: a layer flock kept with cocks. Mark one as a breeder flock on its batch."
          action={
            <Link href="/batches" className="font-semibold text-brand-fg underline-offset-4 hover:underline">
              Go to batches
            </Link>
          }
        />
      ) : (
        <div className="space-y-5">
          <Field id="flockId" label="From breeder flock" error={action.fieldError("flockId")}>
            {(a11y) => (
              <Select {...a11y} value={flockId} onChange={(e) => pickFlock(e.target.value)}>
                {flocks.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.code}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            id="collectedOn"
            label="Collected on"
            error={action.fieldError("collectedOn")}
            hint={
              chosenDay
                ? `${n(chosenDay.left)} of ${n(chosenDay.good)} good eggs left to set (${trays(chosenDay.left)}).`
                : "Days with eggs logged in the last two weeks."
            }
          >
            {(a11y) => (
              <Select {...a11y} value={collectedOn} onChange={(e) => pickDay(e.target.value)}>
                {!flock?.days.length && <option value="">No eggs logged lately</option>}
                {flock?.days.map((d) => (
                  <option key={d.date} value={d.date} disabled={!d.left}>
                    {day(d.date)}: {n(d.left)} eggs{d.left ? "" : " (all set)"}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="eggs" label="Eggs to set" error={action.fieldError("eggs")}>
              {(a11y) => (
                <Input
                  {...a11y}
                  inputMode="numeric"
                  className="num"
                  placeholder="600"
                  value={eggs}
                  onChange={(e) => setEggs(e.target.value.replace(/\D/g, "").slice(0, 7))}
                />
              )}
            </Field>
            <Field
              id="incubatorId"
              label="In incubator"
              error={action.fieldError("incubatorId")}
              hint={incubator ? `Room for ${n(incubator.room)} of ${n(incubator.capacity)}` : undefined}
            >
              {(a11y) => (
                <Select {...a11y} value={incubatorId} onChange={(e) => setIncubatorId(e.target.value)}>
                  {!incubators.length && <option value="">No incubators</option>}
                  {incubators.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <p className="rounded-xl bg-surface-subtle px-3 py-2.5 text-sm text-fg">
            Set today, they hatch on <strong>{formatRange({ from: hatchDayOf(today), to: hatchDayOf(today) })}</strong>.
            They leave the egg stock now.
          </p>
        </div>
      )}
    </Sheet>
  );
}

const whole = (v: string) => v.replace(/\D/g, "").slice(0, 7);

/**
 * The first candling, on day 7 to 10: the clear (infertile) eggs and early dead taken out. Clear
 * eggs are good to eat: sold, they go back into the egg stock.
 */
function CandleSheet({
  setting,
  today,
  onClose,
  onDone,
}: {
  setting: SettingView;
  today: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [clear, setClear] = React.useState(setting.candling ? String(setting.candling.clear) : "");
  const [earlyDead, setEarlyDead] = React.useState(setting.candling ? String(setting.candling.earlyDead) : "");
  const [clearsTo, setClearsTo] = React.useState<ClearsTo>(setting.candling?.clearsTo ?? "sold");
  const action = useAction();
  const clears = Number(clear || 0);
  const rate = fertility(setting.eggs, clears);

  const save = () =>
    void action.run(
      () =>
        apiRequest<SettingView>(`/api/hatchery/settings/${setting.id}/candling`, "POST", {
          on: setting.candling?.on ?? today,
          clear: clears,
          earlyDead: Number(earlyDead || 0),
          clearsTo,
          version: setting.version,
        }),
      { onSuccess: (s) => onDone(`${s.number} candled: ${s.fertility}% fertile, ${n(s.eggsIn)} eggs still in.`) },
    );

  return (
    <Sheet
      open
      onClose={() => !action.busy && onClose()}
      title={`Candle ${setting.number}`}
      subtitle={`${n(setting.eggs)} eggs from ${setting.flockCode}, day ${setting.day}`}
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          <p className="num flex items-baseline justify-between text-sm" aria-live="polite">
            <span className="text-fg-muted">Fertility</span>
            <span className="text-lg font-semibold text-fg">{rate === null ? "–" : `${rate}%`}</span>
          </p>
          <Button size="lg" fullWidth loading={action.busy} onClick={save}>
            Save candling
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3">
          <Field id="clear" label="Clear eggs" error={action.fieldError("clear")} hint="Infertile: light shows through">
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                className="num"
                placeholder="0"
                value={clear}
                onChange={(e) => setClear(whole(e.target.value))}
              />
            )}
          </Field>
          <Field
            id="earlyDead"
            label="Early dead"
            error={action.fieldError("earlyDead")}
            hint="A blood ring, no growth"
          >
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                className="num"
                placeholder="0"
                value={earlyDead}
                onChange={(e) => setEarlyDead(whole(e.target.value))}
              />
            )}
          </Field>
        </div>
        <div className="space-y-1.5">
          <span className="text-sm font-semibold text-fg">What happens to the clears</span>
          <Segmented<ClearsTo>
            label="What happens to the clears"
            className="w-full"
            value={clearsTo}
            onChange={setClearsTo}
            options={[
              { value: "sold", label: "Back to stock to sell" },
              { value: "discarded", label: "Thrown away" },
            ]}
          />
        </div>
      </div>
    </Sheet>
  );
}

/** The move to the hatcher on day 18, with the late dead taken out. */
function MoveSheet({
  setting,
  hatchers,
  today,
  onClose,
  onDone,
}: {
  setting: SettingView;
  hatchers: { id: string; name: string }[];
  today: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [lateDead, setLateDead] = React.useState(setting.transfer ? String(setting.transfer.lateDead) : "");
  const others = hatchers.filter((h) => h.id !== setting.incubatorId);
  const [hatcherId, setHatcherId] = React.useState(
    setting.transfer ? (setting.transfer.hatcherId ?? "") : (others[0]?.id ?? ""),
  );
  const action = useAction();
  const still = setting.eggs - (setting.candling ? setting.candling.clear + setting.candling.earlyDead : 0);

  const save = () =>
    void action.run(
      () =>
        apiRequest<SettingView>(`/api/hatchery/settings/${setting.id}/transfer`, "POST", {
          on: setting.transfer?.on ?? today,
          lateDead: Number(lateDead || 0),
          hatcherId: hatcherId || null,
          version: setting.version,
        }),
      {
        onSuccess: (s) =>
          onDone(
            `${s.number}: ${n(s.eggsIn)} eggs ${s.transfer?.hatcherName ? `in ${s.transfer.hatcherName}` : "left to hatch"}.`,
          ),
      },
    );

  return (
    <Sheet
      open
      onClose={() => !action.busy && onClose()}
      title={`Move ${setting.number} to hatch`}
      subtitle={`Day ${setting.day}: the last three days, without turning`}
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          <Button size="lg" fullWidth loading={action.busy} onClick={save}>
            Save the move
          </Button>
        </div>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field id="lateDead" label="Late dead" error={action.fieldError("lateDead")} hint={`Of ${n(still)} still in`}>
          {(a11y) => (
            <Input
              {...a11y}
              inputMode="numeric"
              className="num"
              placeholder="0"
              value={lateDead}
              onChange={(e) => setLateDead(whole(e.target.value))}
            />
          )}
        </Field>
        <Field id="hatcherId" label="Into" error={action.fieldError("hatcherId")}>
          {(a11y) => (
            <Select {...a11y} value={hatcherId} onChange={(e) => setHatcherId(e.target.value)}>
              <option value="">Stays in {setting.incubatorName}</option>
              {others.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
    </Sheet>
  );
}

/** Settings that have hatched: how well, what each chick cost, and where the chicks went. */
export function Hatched({ settings }: { settings: SettingView[] }) {
  const done = settings.filter((s) => s.hatch);
  if (!done.length) return null;
  return (
    <Panel title="Hatched" description="How each setting hatched, and what each chick cost.">
      <ul aria-label="Hatched settings" className="divide-y divide-line">
        {done.map((s) => {
          const h = s.hatch!;
          return (
            <li key={s.id} className="space-y-0.5 py-3">
              <p className="flex flex-wrap items-center gap-2 font-semibold text-fg-heading">
                {s.number}
                <Badge tone="success">{h.ofSet ?? 0}% of set</Badge>
                {h.ofFertile !== null && <Badge tone="info">{h.ofFertile}% of fertile</Badge>}
              </p>
              <p className="num text-sm text-fg-muted">
                {n(h.good)} good chicks from {n(s.eggs)} eggs ({s.flockCode}) on {day(h.on)}
                {h.costPerChickKobo !== null ? ` · ${formatNaira(h.costPerChickKobo)} a chick` : ""} ·{" "}
                {h.batchId ? (
                  <Link
                    href={`/batches/${h.batchId}`}
                    className="font-semibold text-brand-fg underline-offset-4 hover:underline"
                  >
                    {h.batchCode}
                  </Link>
                ) : (
                  "in stock to sell"
                )}
              </p>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
