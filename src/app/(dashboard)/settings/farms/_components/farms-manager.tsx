"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { AddFarmFlow, FarmAnswers } from "./farm-flow";
import { ConfirmDialog, Fab } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/auth/client";
import type { FarmView } from "@/lib/farms/manage";
import { refreshWhenOnline } from "@/lib/offline/outbox";

const count = (n: number) => n.toLocaleString("en-NG");
const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;

/**
 * The business's farms as cards: add one (a flow), change one (its answers, a question each), close
 * one that has no birds left (or open it again), and go to a farm's houses. Owners only.
 */
export function FarmsManager({ farms }: { farms: FarmView[] }) {
  const router = useRouter();
  const [editing, setEditing] = React.useState<FarmView | "new" | null>(null);
  const [opening, setOpening] = React.useState<string | null>(null);
  const [closing, setClosing] = React.useState(false);
  const working = farms.filter((f) => f.status === "active");
  const current = editing && editing !== "new" ? editing : null;
  const saved = (message: string) => {
    setEditing(null);
    setClosing(false);
    toast.success(message);
    refreshWhenOnline(router);
  };

  // A farm's houses are on the Houses page, for the farm in view: move to this farm, then go there.
  const openHouses = async (farm: FarmView) => {
    setOpening(farm.id);
    try {
      await apiRequest("/api/farms/current", "POST", { farm: farm.id });
      router.push("/settings/houses");
      router.refresh();
    } catch {
      toast.error(`${farm.name} couldn't be opened. Try again.`);
    } finally {
      setOpening(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">
          <span className="num font-semibold text-fg">{working.length}</span>{" "}
          {working.length === 1 ? "working farm" : "working farms"}
          {farms.length > working.length && <> · {farms.length - working.length} closed</>}
        </p>
        <Button size="sm" className="hidden lg:inline-flex" onClick={() => setEditing("new")}>
          <Plus /> Add farm
        </Button>
      </div>

      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {farms.map((farm) => (
          <li key={farm.id}>
            <button
              type="button"
              onClick={() => setEditing(farm)}
              aria-label={`${farm.name}${farm.status === "closed" ? ", closed" : ""}. Edit`}
              className="focus-ring flex w-full flex-col gap-3 rounded-xl border border-line bg-surface p-4 text-left shadow-card transition-colors hover:border-line-strong active:bg-surface-subtle"
            >
              <span className="flex items-start justify-between gap-3">
                <span className="text-lg font-bold text-fg-heading">{farm.name}</span>
                <Badge tone={farm.status === "closed" ? "neutral" : "success"}>
                  {farm.status === "closed" ? "Closed" : "Working"}
                </Badge>
              </span>
              <span className="num text-2xl font-semibold text-fg">
                {count(farm.liveBirds)} <span className="text-sm font-normal text-fg-muted">live birds</span>
              </span>
              <span className="text-xs text-fg-subtle">
                {[plural(farm.houses, "house", "houses"), farm.state, farm.address].filter(Boolean).join(" · ")}
              </span>
            </button>
            {farm.status === "active" && (
              <button
                type="button"
                disabled={opening !== null}
                onClick={() => void openHouses(farm)}
                className="focus-ring mt-1.5 inline-block rounded px-1 text-sm font-semibold text-brand-fg underline-offset-4 hover:underline disabled:opacity-60"
              >
                {opening === farm.id ? "Opening…" : `Houses on ${farm.name}`}
              </button>
            )}
          </li>
        ))}
      </ul>

      <Fab label="Add farm" icon={<Plus />} onClick={() => setEditing("new")} />

      {editing === "new" && <AddFarmFlow farms={farms} onClose={() => setEditing(null)} onSaved={saved} />}
      {editing && editing !== "new" && !closing && (
        <FarmAnswers
          key={editing.id}
          farm={editing}
          onClose={() => setEditing(null)}
          onSaved={saved}
          onCloseFarm={() => setClosing(true)}
        />
      )}

      <ConfirmDialog
        open={closing}
        onOpenChange={setClosing}
        title={`Close ${current?.name ?? "this farm"}?`}
        description="It leaves the farm switcher and nothing new happens on it. Its history stays, and you can open it again."
        confirmLabel="Close farm"
        onConfirm={async () => {
          if (!current) return;
          await apiRequest(`/api/farms/${current.id}/close`, "POST");
          saved(`${current.name} closed.`);
        }}
      />
    </div>
  );
}
