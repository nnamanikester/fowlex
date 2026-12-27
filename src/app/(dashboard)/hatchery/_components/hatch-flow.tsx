"use client";

import * as React from "react";
import { Bird, CircleCheck, Store } from "lucide-react";

import { HouseStep } from "../../batches/_components/house-step";
import { PlacementCheck } from "../../batches/_components/placement-check";
import {
  ChoiceStep,
  ConfirmSentence,
  CountStep,
  FlowBar,
  FlowSheet,
  MoreDetail,
  nextAction,
  Question,
  useFlow,
} from "@/components/flow";
import { HelpLink } from "@/components/help/help-link";
import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import { BATCH_TYPE_LABELS, type BatchType } from "@/lib/batches/rules";
import type { PlacementWarning } from "@/lib/batches/service";
import { naira, savedOnPhone } from "@/lib/flows/words";
import { costPerChick, type HatchDestination, hatchRates } from "@/lib/hatchery/rules";
import type { SettingView } from "@/lib/hatchery/settings";

type Step = "hatched" | "culls" | "to" | "type" | "house" | "confirm";
const n = (x: number) => x.toLocaleString("en-NG");
const chicksOf = (x: number) => `${n(x)} chick${x === 1 ? "" : "s"}`;

/**
 * Hatch day, one question a screen (docs/flows.md): how many hatched, how many culled, where the
 * good chicks go (asked only of someone who can place a batch), and for a new batch what they're
 * for and the house (the empty ones). The eggs that didn't hatch are worked out (the eggs still in
 * less the chicks), and the breed is the flock's; both can be changed under "More detail". A new
 * batch's chicks cost what they cost to hatch: no chicks expense is recorded.
 */
export function HatchFlow({
  setting,
  flockBreed,
  houses,
  canPlace,
  today,
  onClose,
  onDone,
}: {
  setting: SettingView;
  /** The breed of the flock the eggs came from: the new batch's breed unless changed. */
  flockBreed?: string;
  houses: { id: string; name: string; inUse: boolean; birds?: number }[];
  /** Can place a batch (else the chicks go into stock). */
  canPlace: boolean;
  today: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [requestId] = useRequestId();
  const [hatched, setHatched] = React.useState(0);
  const [culls, setCulls] = React.useState(0);
  const [deadInShell, setDeadInShell] = React.useState<number | null>(null);
  const [to, setTo] = React.useState<HatchDestination | null>(canPlace ? null : "stock");
  const [type, setType] = React.useState<BatchType | null>(null);
  const [houseId, setHouseId] = React.useState<string | null>(null);
  const [breed, setBreed] = React.useState(flockBreed ?? "");
  const [tried, setTried] = React.useState(false);
  const [warnings, setWarnings] = React.useState<PlacementWarning[] | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  // What hatching today costs so far (the eggs' value and the hatchery's share), fetched on opening.
  const [cost, setCost] = React.useState<{ eggValueKobo: number; hatcheryKobo: number } | null>(null);
  React.useEffect(() => {
    let live = true;
    apiRequest<{ eggValueKobo: number; hatcheryKobo: number }>(
      `/api/hatchery/settings/${setting.id}/hatch-cost`,
      "GET",
    ).then(
      (c) => live && setCost(c),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [setting.id]);

  const order: Step[] = [
    "hatched",
    "culls",
    ...(canPlace ? (["to"] as const) : []),
    ...(to === "batch" ? (["type", "house"] as const) : []),
    "confirm",
  ];
  const flow = useFlow(order);
  const go = (step: Step) => {
    setTried(false);
    setFailure(null);
    setWarnings(null);
    flow.go(step);
  };
  const after = (step: Step) => order[order.indexOf(step) + 1];

  const good = Math.max(0, hatched - culls);
  // The eggs still in that didn't give a chick died in the shell, unless they say otherwise.
  const unhatched = deadInShell ?? Math.max(0, setting.eggsIn - hatched);
  const fertile = setting.candling ? setting.eggs - setting.candling.clear : null;
  const rates = hatchRates(setting.eggs, fertile, hatched);
  const each = cost ? costPerChick(cost.eggValueKobo, cost.hatcheryKobo, good) : null;
  const house = houses.find((h) => h.id === houseId);

  const blocker: Partial<Record<Step, string>> = {
    hatched:
      hatched < 1
        ? "Say how many chicks hatched."
        : hatched > setting.eggsIn
          ? `Only ${n(setting.eggsIn)} eggs are still in.`
          : undefined,
    culls: culls > hatched ? "There can't be more culled than hatched." : undefined,
  };
  const next = () => {
    setTried(true);
    if (blocker[flow.at]) return;
    go(after(flow.at));
  };

  const save = async (confirm = false) => {
    setFailure(null);
    setBusy(true);
    try {
      const sent = await sendOrKeep<SettingView>(
        `/api/hatchery/settings/${setting.id}/hatch`,
        {
          on: today,
          hatched,
          culls,
          deadInShell: unhatched,
          to,
          ...(to === "batch" && { batch: { type, houseId, breed: breed.trim() } }),
          version: setting.version,
          confirm,
        },
        { requestId, label: `${setting.number} hatched` },
      );
      if (sent.queued) return onDone(savedOnPhone(`${setting.number} hatched`));
      const s = sent.result;
      const where = s.hatch?.batchCode ? `in ${s.hatch.batchCode}` : "in stock to sell";
      onDone(`${s.number} hatched: ${n(s.hatch!.good)} chicks ${where}, ${s.hatch!.ofSet ?? 0}% of the eggs set.`);
    } catch (e) {
      const err = e as AuthError;
      if (err.code === "needs_confirmation") setWarnings((err.details as { warnings: PlacementWarning[] }).warnings);
      else setFailure(err);
    } finally {
      setBusy(false);
    }
  };

  const kind = type ? BATCH_TYPE_LABELS[type].toLowerCase() : "chicks";
  const sentence =
    `${setting.number} hatched ${chicksOf(hatched)}${culls ? `, ${n(culls)} culled` : ""}. ` +
    (to === "batch"
      ? `${chicksOf(good)} go into a new batch of ${breed.trim() ? `${breed.trim()} ` : ""}${kind} in ${house?.name ?? "the house"}, starting today.`
      : `${chicksOf(good)} go into stock as day-old chicks to sell.`) +
    ` That's ${rates.ofSet ?? 0}% of the eggs set${each ? `, about ${naira(each)} a chick` : ""}.`;

  const primary =
    flow.at === "confirm"
      ? {
          label: to === "batch" ? `Put ${n(good)} in` : `Put ${n(good)} in stock`,
          onClick: () => void save(),
          loading: busy,
          icon: <CircleCheck />,
        }
      : flow.at === "hatched" || flow.at === "culls"
        ? nextAction(next)
        : null;

  return (
    <FlowSheet
      title={`Hatch ${setting.number}`}
      help={<HelpLink screen="sheet:hatch" />}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={!canPlace || to ? order.length : null}
      step={flow.at}
      order={order}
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
          <FlowBar
            onBack={flow.back && (() => go(order[flow.index - 1]))}
            primary={primary}
            problem={failure?.message ?? (tried ? blocker[flow.at] : undefined)}
            busy={busy}
          />
        )
      }
    >
      {flow.at === "hatched" && (
        <Question
          title="How many chicks hatched?"
          hint={`${n(setting.eggsIn)} eggs from ${setting.flockCode} are still in.`}
        >
          <CountStep
            id="hatched"
            label="Chicks hatched"
            unit="chick"
            value={hatched}
            onChange={setHatched}
            max={setting.eggsIn}
            invalid={tried && !!blocker.hatched}
          />
        </Question>
      )}

      {flow.at === "culls" && (
        <Question title="How many did you cull?" hint="Weak or crippled chicks taken out. 0 if none.">
          <CountStep
            id="culls"
            label="Culled"
            unit="chick"
            value={culls}
            onChange={setCulls}
            max={hatched}
            invalid={tried && !!blocker.culls}
          />
        </Question>
      )}

      {flow.at === "to" && (
        <Question title={`Where do the ${chicksOf(good)} go?`}>
          <ChoiceStep<HatchDestination>
            value={to}
            options={[
              {
                value: "batch",
                title: "Into a new batch",
                detail: "Grown on the farm, in a house",
                icon: <Bird aria-hidden />,
              },
              {
                value: "stock",
                title: "Day-old chicks to sell",
                detail: "Into stock, sold by the chick",
                icon: <Store aria-hidden />,
              },
            ]}
            onChoose={(t) => {
              setTo(t);
              go(t === "batch" ? "type" : "confirm");
            }}
          />
        </Question>
      )}

      {flow.at === "type" && (
        <Question title="What are they for?">
          <ChoiceStep<BatchType>
            value={type}
            options={[
              { value: "broiler", title: BATCH_TYPE_LABELS.broiler, detail: "Grown for meat" },
              { value: "layer", title: BATCH_TYPE_LABELS.layer, detail: "Kept for eggs" },
            ]}
            onChoose={(t) => {
              setType(t);
              go("house");
            }}
          />
        </Question>
      )}

      {flow.at === "house" && (
        <Question title="Which house are they going into?">
          <HouseStep
            value={houseId}
            houses={houses.map((h) => ({ id: h.id, name: h.name, birds: h.birds ?? (h.inUse ? 1 : 0) }))}
            onPick={(id) => {
              setHouseId(id);
              go("confirm");
            }}
          />
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>{sentence}</ConfirmSentence>
            <MoreDetail>
              <Field
                id="deadInShell"
                label="Dead in the shell"
                hint={`The eggs that didn't hatch: ${n(Math.max(0, setting.eggsIn - hatched))} worked out.`}
              >
                {(a11y) => (
                  <Input
                    {...a11y}
                    inputMode="numeric"
                    className="num"
                    value={String(unhatched)}
                    onChange={(e) => setDeadInShell(Number(e.target.value.replace(/\D/g, "").slice(0, 7) || 0))}
                  />
                )}
              </Field>
              {to === "batch" && (
                <Field
                  id="breed"
                  label="Breed"
                  hint={flockBreed ? `The flock's: ${flockBreed}` : "Empty: the flock's breed"}
                >
                  {(a11y) => (
                    <Input {...a11y} value={breed} maxLength={60} onChange={(e) => setBreed(e.target.value)} />
                  )}
                </Field>
              )}
            </MoreDetail>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
