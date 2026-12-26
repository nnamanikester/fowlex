"use client";

import Link from "next/link";
import { Warehouse } from "lucide-react";

import { EmptyState } from "@/components/kit";
import { Sheet } from "@/components/ui/sheet";

/** No houses yet: a batch has nowhere to go. */
export function NoHouses({
  open,
  onClose,
  title,
  canManageHouses,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  canManageHouses: boolean;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title} subtitle="Chicks go into a house">
      <EmptyState
        icon={<Warehouse />}
        title="Add a house first"
        description={
          canManageHouses
            ? "Batches are placed in houses. Add your houses, with how many birds each holds."
            : "Batches are placed in houses. Ask an owner to add the farm's houses in Settings."
        }
        action={
          canManageHouses ? (
            <Link href="/settings/houses" className="font-semibold text-brand-fg underline">
              Add houses
            </Link>
          ) : undefined
        }
      />
    </Sheet>
  );
}
