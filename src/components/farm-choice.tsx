"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { Field } from "@/components/auth/field";
import { SwitchingFarm } from "@/components/shell/farm-switcher";
import { FilterMenu } from "@/components/kit/filter-menu";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import type { FarmOption } from "@/lib/farms/view";
import { useWorkspace } from "@/lib/workspace";

/** A farm's name from its id; "Whole business" for what's no one farm's. */
export const farmNameOf = (farms: FarmOption[], id: string | null | undefined) =>
  id ? (farms.find((f) => f.id === id)?.name ?? "") : "Whole business";

/** Whether lists say whose each row is: the person works on more than one farm. */
export function useShowsFarms() {
  const { farms } = useWorkspace();
  return farms.length > 1;
}

/**
 * The farm a new farm record goes to. While every farm is in view (and they have more than one),
 * the form asks (`asks`), starting with none chosen so nobody adds to the wrong farm by default;
 * otherwise it's the farm they're on. `farm` is what to send: `apiRequest(url, "POST", body, { farm })`.
 */
export function useFarmChoice(initial = "") {
  const { farms, farm, allFarms } = useWorkspace();
  const asks = allFarms && farms.length > 1;
  const [chosen, setChosen] = React.useState(initial);
  const farmId = asks ? chosen : (farm?.id ?? "");
  return {
    asks,
    farms,
    farmId,
    setFarmId: setChosen,
    /** What to pass to apiRequest: the chosen farm while every farm is in view, else nothing. */
    farm: asks ? chosen || null : undefined,
    /** The form's own check: a farm must be chosen first. */
    missing: asks && !chosen ? "Choose which farm this is for." : undefined,
  };
}

/** "Farm" in a create sheet while every farm is in view: which of their farms the record goes to. */
export function FarmField({
  value,
  onChange,
  error,
  id = "farmId",
  hint,
}: {
  value: string;
  onChange: (farmId: string) => void;
  error?: string;
  id?: string;
  hint?: React.ReactNode;
}) {
  const { farms } = useWorkspace();
  return (
    <Field id={id} label="Farm" error={error} hint={hint ?? "You're looking at every farm: say which one this is for."}>
      {(props) => (
        <Select {...props} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>
            Choose a farm
          </option>
          {farms.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/** A list's farm filter, when the person works on more than one farm. */
export function FarmFilter({ value, onChange }: { value: string; onChange: (farmId: string) => void }) {
  const { farms } = useWorkspace();
  if (farms.length < 2) return null;
  return (
    <FilterMenu
      label="Farm"
      value={value}
      anyLabel="All farms"
      options={farms.map((f) => ({ value: f.id, label: f.name }))}
      onChange={onChange}
    />
  );
}

/**
 * Which farm a farm page (the daily log, the hatchery) opens while every farm is in view, kept in
 * the page's address (`?farm=`) so the switcher stays on every farm. Only shown when there's a
 * choice to make.
 */
export function FarmTabs({ farms, current, what }: { farms: FarmOption[] | null; current: string; what: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  // Like the switcher: "Opening …" over the screen until the farm's page is in.
  const [opening, setOpening] = React.useState<string | null>(null);
  const [moving, startMove] = React.useTransition();
  if (!farms || farms.length < 2) return null;
  const choose = (farmId: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("farm", farmId);
    setOpening(farms.find((f) => f.id === farmId)?.name ?? null);
    startMove(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  };
  return (
    <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
      {moving && <SwitchingFarm name={opening} />}
      <p className="text-sm text-fg-muted">You&apos;re looking at every farm. Whose {what}?</p>
      {farms.length <= 4 ? (
        <Segmented
          label={`Whose ${what}`}
          size="sm"
          value={current}
          onChange={choose}
          options={farms.map((f) => ({ value: f.id, label: f.name }))}
        />
      ) : (
        <Select
          aria-label={`Whose ${what}`}
          className="sm:w-64"
          value={current}
          onChange={(e) => choose(e.target.value)}
        >
          {farms.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </Select>
      )}
    </div>
  );
}
