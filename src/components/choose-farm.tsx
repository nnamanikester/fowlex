"use client";

import { Warehouse } from "lucide-react";

import { EmptyState } from "@/components/kit/empty-state";
import { PageHeader } from "@/components/kit/page-header";
import { useChooseFarm } from "@/components/shell/farm-switcher";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/lib/workspace";

/**
 * Shown on a farm's page (batches, the daily log, stock) while every farm is in view: which farm to
 * open, so it's always clear where new records go. On a record's own page, its farm comes first.
 * Someone with no farm is told so, calmly.
 */
export function ChooseFarm({ what, farmId }: { what: string; farmId?: string }) {
  const { farms } = useWorkspace();
  const [busy, choose, cover] = useChooseFarm();
  const own = farms.find((f) => f.id === farmId);
  // Someone given no farm (or whose farms have closed) has nothing to open yet.
  if (!farms.length)
    return (
      <EmptyState
        icon={<Warehouse />}
        title="No farm yet"
        description={`You aren't working on a farm yet, so there's no ${what} to show. An owner can give you a farm from the team page.`}
      />
    );
  return (
    <>
      {cover}
      <EmptyState
        icon={<Warehouse />}
        title={own ? `This is on ${own.name}` : "Choose a farm"}
        description={
          own ? `Open ${own.name} to see and change it.` : `You're looking at every farm. Open one to see its ${what}.`
        }
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {(own ? [own] : farms).map((f) => (
              <Button
                key={f.id}
                variant={own ? "primary" : "secondary"}
                loading={busy}
                onClick={() => void choose(f.id)}
              >
                Open {f.name}
              </Button>
            ))}
          </div>
        }
      />
    </>
  );
}

/** A farm's page, while every farm is in view: its title, then which farm to open. */
export function FarmFirst({ title, what, farmId }: { title: string; what: string; farmId?: string }) {
  return (
    <>
      <PageHeader title={title} />
      <ChooseFarm what={what} farmId={farmId} />
    </>
  );
}
