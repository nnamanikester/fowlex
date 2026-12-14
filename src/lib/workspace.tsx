"use client";

import * as React from "react";

import type { MembershipChoice } from "@/lib/auth/memberships";
import { can as roleCan, type Permission, type Role } from "@/lib/auth/permissions";
import type { FarmOption } from "@/lib/farms/view";
import { useStored } from "@/lib/use-stored";

export type Me = { id: string; name: string; email: string; role: Role };

/** What the shell needs to know about a batch: enough for the switcher and the breadcrumb. */
export type BatchSummary = {
  id: string;
  code: string;
  house: string;
  status: "planned" | "active" | "selling";
  /** Age in days: Day 0 is placement day; negative while planned. */
  day: number;
  liveBirds: number;
  /** Its farm, named while every farm is in view (one farm's batches need no saying). */
  farm?: { id: string; name: string };
};

type Workspace = {
  me: Me;
  /** What the farm goes by in the app (its app name, or its business name). */
  farmName: string;
  /** Their farms of the business (one, for most), the one being worked on, and whether all are in view. */
  farms: FarmOption[];
  farm: FarmOption | null;
  allFarms: boolean;
  /** Whether they may see every farm at once (owners and finance on every farm). */
  canSeeAll: boolean;
  /** Every business they work in (the one open is `membershipId`), for the business switcher. */
  businesses: MembershipChoice[];
  can: (permission: Permission) => boolean;
  /** Batches on the farm now (active or selling), newest first. */
  batches: BatchSummary[];
  /** The batch the farm pages focus on; null when there are none. */
  batch: BatchSummary | null;
  setBatch: (id: string) => void;
  /** Counts that need attention, by page: `{ "/inventory": 3 }` for three items running low. */
  badges: Record<string, number>;
};

const WorkspaceContext = React.createContext<Workspace | null>(null);
const NO_BADGES: Record<string, number> = {};
const NO_FARMS: FarmOption[] = [];
const NO_BUSINESSES: MembershipChoice[] = [];

/** Who is signed in, what they can do, and the batch the pages look at (remembered per browser). */
export function WorkspaceProvider({
  me,
  farmName = "",
  farms = NO_FARMS,
  farmId = "",
  allFarms = false,
  canSeeAll = false,
  businesses = NO_BUSINESSES,
  batches,
  badges = NO_BADGES,
  children,
}: {
  me: Me;
  farmName?: string;
  farms?: FarmOption[];
  farmId?: string;
  allFarms?: boolean;
  canSeeAll?: boolean;
  businesses?: MembershipChoice[];
  batches: BatchSummary[];
  badges?: Record<string, number>;
  children: React.ReactNode;
}) {
  const [chosen, setChosen] = useStored("fowlex_batch", "");
  const batch = batches.find((b) => b.id === chosen) ?? batches[0] ?? null;
  const value = React.useMemo<Workspace>(
    () => ({
      me,
      farmName,
      farms,
      farm: farms.find((f) => f.id === farmId) ?? null,
      allFarms,
      canSeeAll,
      businesses,
      can: (permission) => roleCan(me.role, permission),
      batches,
      batch,
      setBatch: setChosen,
      badges,
    }),
    [me, farmName, farms, farmId, allFarms, canSeeAll, businesses, batches, batch, setChosen, badges],
  );
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

/** The name the business goes by (its app name, else its business name); empty outside the dashboard. */
export function useBusinessName() {
  return React.useContext(WorkspaceContext)?.farmName ?? "";
}

export function useWorkspace() {
  const workspace = React.useContext(WorkspaceContext);
  if (!workspace) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return workspace;
}
