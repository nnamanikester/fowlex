"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronsUpDown, Layers, Warehouse } from "lucide-react";

import { RailTip } from "./rail-tip";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/menu";
import { ALL_FARMS, canSeeAllFarms, canSwitchFarms } from "@/lib/farms/view";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace";
import { toast } from "sonner";

/** Moves to a farm (or every farm), then shows the page again for it. */
export function useChooseFarm() {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const choose = React.useCallback(
    async (choice: string) => {
      setBusy(true);
      const response = await fetch("/api/farms/current", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ farm: choice }),
      }).catch(() => null);
      setBusy(false);
      if (!response?.ok) {
        toast.error("That farm couldn't be opened. Try again.");
        return;
      }
      router.refresh();
    },
    [router],
  );
  return [busy, choose] as const;
}

/**
 * Which farm the pages show: one of the business's farms, or every farm at once for those who see
 * the business's totals. Only there when the business has more than one farm and the person may
 * move between them.
 */
export function FarmSwitcher({ rail = false }: { rail?: boolean }) {
  const { farms, farm, allFarms, me } = useWorkspace();
  const [busy, choose] = useChooseFarm();
  if (farms.length < 2 || !canSwitchFarms(me.role)) return null;

  const label = allFarms ? "All farms" : (farm?.name ?? "Choose a farm");
  return (
    <Menu
      label="Switch farm"
      className={rail ? "w-64" : undefined}
      matchWidth={!rail}
      trigger={({ ref, open, ...props }) => (
        <button
          ref={ref}
          type="button"
          {...props}
          disabled={busy}
          aria-label={`Farm: ${label}. Switch farm`}
          className={cn(
            "focus-ring flex h-10 w-full items-center gap-2.5 rounded-xl text-sm text-nav-fg ring-1 ring-inset ring-white/[0.08] transition-colors hover:bg-white/[0.05]",
            rail ? "justify-center" : "px-3",
            open && "bg-white/[0.05]",
          )}
        >
          {allFarms ? (
            <Layers className="size-4 shrink-0 text-nav-muted" aria-hidden />
          ) : (
            <Warehouse className="size-4 shrink-0 text-nav-muted" aria-hidden />
          )}
          {!rail && (
            <>
              <span className="min-w-0 flex-1 truncate text-left font-semibold">{label}</span>
              <ChevronsUpDown className="size-4 shrink-0 text-nav-subtle" aria-hidden />
            </>
          )}
          {rail && <RailTip>{label}</RailTip>}
        </button>
      )}
    >
      <MenuLabel>Farms</MenuLabel>
      {farms.map((f) => {
        const current = !allFarms && f.id === farm?.id;
        return (
          <MenuItem
            key={f.id}
            selected={current}
            onSelect={() => void choose(f.id)}
            icon={<Warehouse />}
            hint={current ? <Check className="size-4 text-brand-fg" aria-label="Current farm" /> : f.state}
          >
            {f.name}
          </MenuItem>
        );
      })}
      {canSeeAllFarms(me.role) && (
        <>
          <MenuSeparator />
          <MenuItem
            selected={allFarms}
            onSelect={() => void choose(ALL_FARMS)}
            icon={<Layers />}
            hint={allFarms ? <Check className="size-4 text-brand-fg" aria-label="Current view" /> : undefined}
          >
            All farms
          </MenuItem>
        </>
      )}
    </Menu>
  );
}
