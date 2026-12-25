"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, Bird, Egg, Lightbulb, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog, EmptyState, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/auth/client";
import { CANDLING_FROM_DAY, HATCH_FROM_DAY, INCUBATION_DAYS, TRANSFER_FROM_DAY } from "@/lib/hatchery/rules";
import type { SetChoices, SettingView } from "@/lib/hatchery/settings";
import { CandleFlow, MoveFlow } from "./candle-flow";
import { HatchFlow } from "./hatch-flow";
import { SetEggsFlow } from "./set-eggs-flow";
import { formatNaira } from "@/lib/money";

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
  houses?: { id: string; name: string; inUse: boolean; birds?: number }[];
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
        <SetEggsFlow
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
        <HatchFlow
          flockBreed={choices.flocks.find((f) => f.id === hatching.flockId)?.breed}
          setting={hatching}
          houses={houses}
          canPlace={canPlace}
          today={today}
          onClose={() => setHatching(null)}
          onDone={done}
        />
      )}
      {candling && <CandleFlow setting={candling} today={today} onClose={() => setCandling(null)} onDone={done} />}
      {moving && (
        <MoveFlow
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
