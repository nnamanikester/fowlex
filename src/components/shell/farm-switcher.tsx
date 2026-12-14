"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Check, ChevronsUpDown, Layers, Loader2, Warehouse } from "lucide-react";

import { RailTip } from "./rail-tip";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/menu";
import { ALL_FARMS } from "@/lib/farms/view";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace";
import { toast } from "sonner";

/**
 * Moves to a farm (or every farm), then shows the page again for it. From the tap until the new
 * farm's page is on screen, a full-screen "Opening …" covers the old one, so it's plain something
 * is happening and nothing on the old farm is tapped meanwhile. Returns that cover to render.
 */
export function useChooseFarm() {
  const router = useRouter();
  const { farms } = useWorkspace();
  const [opening, setOpening] = React.useState<string | null>(null);
  const [refreshing, startRefresh] = React.useTransition();
  const choose = React.useCallback(
    async (choice: string) => {
      setOpening(choice === ALL_FARMS ? "every farm" : (farms.find((f) => f.id === choice)?.name ?? "the farm"));
      const response = await fetch("/api/farms/current", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ farm: choice }),
      }).catch(() => null);
      if (!response?.ok) {
        setOpening(null);
        toast.error("That farm couldn't be opened. Try again.");
        return;
      }
      // The cover stays until the refreshed page is in.
      startRefresh(() => {
        router.refresh();
        setOpening(null);
      });
    },
    [router, farms],
  );
  const busy = opening !== null || refreshing;
  return [busy, choose, busy ? <SwitchingFarm name={opening} /> : null] as const;
}

/** The cover while a farm opens: the whole screen, calm, saying which farm is on its way. */
export function SwitchingFarm({ name }: { name: string | null }) {
  const cover = (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[100] grid place-items-center bg-surface/80 backdrop-blur-sm"
    >
      <div className="flex items-center gap-3 rounded-xl bg-surface-raised px-5 py-4 shadow-lg ring-1 ring-black/5">
        <Loader2 className="size-5 shrink-0 text-brand-fg motion-safe:animate-spin" aria-hidden />
        <span className="text-sm font-semibold text-fg-heading">{name ? `Opening ${name}…` : "Opening the farm…"}</span>
      </div>
    </div>
  );
  // Only ever shown after a tap, in the browser: over everything, from the page's own root.
  return typeof document === "undefined" ? null : createPortal(cover, document.body);
}

/**
 * Which farm the pages show: one of their farms, or every farm at once for those who see the
 * business's totals. Only there when they work on more than one farm.
 */
export function FarmSwitcher({ rail = false }: { rail?: boolean }) {
  const { farms, farm, allFarms, canSeeAll } = useWorkspace();
  const [busy, choose, cover] = useChooseFarm();
  if (farms.length < 2) return null;

  const label = allFarms ? "All farms" : (farm?.name ?? "Choose a farm");
  return (
    <>
      {cover}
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
        {canSeeAll && (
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
    </>
  );
}
