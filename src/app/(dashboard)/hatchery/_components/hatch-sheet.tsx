"use client";

import * as React from "react";

import { PlacementCheck } from "../../batches/_components/placement-check";
import { Field } from "@/components/auth";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { BATCH_TYPE_LABELS, type BatchType } from "@/lib/batches/rules";
import type { PlacementWarning } from "@/lib/batches/service";
import { costPerChick, type HatchDestination, hatchRates } from "@/lib/hatchery/rules";
import type { SettingView } from "@/lib/hatchery/settings";
import { formatNaira } from "@/lib/money";

const n = (x: number) => x.toLocaleString("en-NG");
const whole = (v: string) => v.replace(/\D/g, "").slice(0, 7);
const pct = (v: number | null) => (v === null ? "–" : `${v}%`);

/**
 * Hatch day: chicks out, culls, and eggs that never hatched. Good chicks go into a new batch in a
 * house (their cost is the batch's chick cost) or into stock as day-old chicks to sell.
 */
export function HatchSheet({
  setting,
  houses,
  canPlace,
  today,
  onClose,
  onDone,
}: {
  setting: SettingView;
  houses: { id: string; name: string; inUse: boolean }[];
  /** Can place a batch (else the chicks go into stock). */
  canPlace: boolean;
  today: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [hatched, setHatched] = React.useState("");
  const [culls, setCulls] = React.useState("");
  const [deadInShell, setDeadInShell] = React.useState("");
  const [to, setTo] = React.useState<HatchDestination>(canPlace ? "batch" : "stock");
  const [type, setType] = React.useState<BatchType>("broiler");
  const [houseId, setHouseId] = React.useState(houses.find((h) => !h.inUse)?.id ?? houses[0]?.id ?? "");
  const [breed, setBreed] = React.useState("");
  const [warnings, setWarnings] = React.useState<PlacementWarning[] | null>(null);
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
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const fieldError = (f: string) => (failure?.field === f ? failure.message : undefined);

  const chicks = Number(hatched || 0);
  const good = Math.max(0, chicks - Number(culls || 0));
  const fertile = setting.candling ? setting.eggs - setting.candling.clear : null;
  const rates = hatchRates(setting.eggs, fertile, chicks);
  const each = cost ? costPerChick(cost.eggValueKobo, cost.hatcheryKobo, good) : null;

  const save = async (confirm = false) => {
    setFailure(null);
    setBusy(true);
    try {
      const s = await apiRequest<SettingView>(`/api/hatchery/settings/${setting.id}/hatch`, "POST", {
        on: today,
        hatched: chicks,
        culls: Number(culls || 0),
        deadInShell: Number(deadInShell || 0),
        to,
        ...(to === "batch" && { batch: { type, houseId, breed } }),
        version: setting.version,
        confirm,
      });
      const where = s.hatch?.batchCode ? `in ${s.hatch.batchCode}` : "in stock to sell";
      onDone(`${s.number} hatched: ${n(s.hatch!.good)} chicks ${where}, ${pct(s.hatch!.ofSet)} of the eggs set.`);
    } catch (e) {
      const err = e as AuthError;
      if (err.code === "needs_confirmation") setWarnings((err.details as { warnings: PlacementWarning[] }).warnings);
      else setFailure(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open
      onClose={() => !busy && onClose()}
      title={`Hatch ${setting.number}`}
      subtitle={`${n(setting.eggsIn)} eggs still in, from ${setting.flockCode}`}
      footer={
        <div className="space-y-2">
          <ActionFeedback action={{ failure }} />
          <dl className="num grid grid-cols-3 gap-2 text-sm" aria-live="polite">
            <div>
              <dt className="text-xs text-fg-subtle">Of eggs set</dt>
              <dd className="font-semibold text-fg">{pct(rates.ofSet)}</dd>
            </div>
            <div>
              <dt className="text-xs text-fg-subtle">Of fertile</dt>
              <dd className="font-semibold text-fg">{pct(rates.ofFertile)}</dd>
            </div>
            <div>
              <dt className="text-xs text-fg-subtle">A chick</dt>
              <dd className="font-semibold text-fg">{each === null ? "–" : formatNaira(each)}</dd>
            </div>
          </dl>
          {warnings ? (
            <PlacementCheck
              warnings={warnings}
              busy={busy}
              goLabel="Place anyway"
              onBack={() => setWarnings(null)}
              onGo={() => void save(true)}
            />
          ) : (
            <Button
              size="lg"
              fullWidth
              loading={busy && !warnings}
              disabled={chicks < 1}
              reason="Enter the chicks hatched."
              onClick={() => void save()}
            >
              {to === "batch" ? `Place ${n(good)} chicks` : `Put ${n(good)} chicks in stock`}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        <div className="grid grid-cols-3 gap-3">
          <Field id="hatched" label="Hatched" error={fieldError("hatched")}>
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                className="num"
                placeholder="0"
                value={hatched}
                onChange={(e) => setHatched(whole(e.target.value))}
              />
            )}
          </Field>
          <Field id="culls" label="Culled" error={fieldError("culls")} hint="Weak or crippled">
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                className="num"
                placeholder="0"
                value={culls}
                onChange={(e) => setCulls(whole(e.target.value))}
              />
            )}
          </Field>
          <Field id="deadInShell" label="Dead in shell" error={fieldError("deadInShell")}>
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                className="num"
                placeholder="0"
                value={deadInShell}
                onChange={(e) => setDeadInShell(whole(e.target.value))}
              />
            )}
          </Field>
        </div>

        {canPlace && (
          <div className="space-y-1.5">
            <span className="text-sm font-semibold text-fg">The good chicks</span>
            <Segmented<HatchDestination>
              label="The good chicks"
              className="w-full"
              value={to}
              onChange={setTo}
              options={[
                { value: "batch", label: "Into a new batch" },
                { value: "stock", label: "Day-old chicks to sell" },
              ]}
            />
          </div>
        )}

        {to === "batch" ? (
          <div className="space-y-4">
            <Segmented<BatchType>
              label="What they're for"
              className="w-full"
              value={type}
              onChange={setType}
              options={[
                { value: "broiler", label: `${BATCH_TYPE_LABELS.broiler}: meat` },
                { value: "layer", label: `${BATCH_TYPE_LABELS.layer}: eggs` },
              ]}
            />
            <div className="grid grid-cols-2 gap-3">
              <Field id="houseId" label="Into house" error={fieldError("houseId")}>
                {(a11y) => (
                  <Select {...a11y} value={houseId} onChange={(e) => setHouseId(e.target.value)}>
                    {houses.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                        {h.inUse ? " (in use)" : ""}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field id="breed" label="Breed" error={fieldError("breed")} hint="Empty: the flock's breed">
                {(a11y) => <Input {...a11y} value={breed} maxLength={60} onChange={(e) => setBreed(e.target.value)} />}
              </Field>
            </div>
            <p className="text-sm text-fg-muted">
              The batch starts today at Day 0. Its chicks cost what they cost to hatch: no chicks expense is recorded.
            </p>
          </div>
        ) : (
          <p className="text-sm text-fg-muted">They go into stock as day-old chicks, to sell on orders by the chick.</p>
        )}
      </div>
    </Sheet>
  );
}
