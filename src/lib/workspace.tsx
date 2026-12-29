"use client";

import * as React from "react";

import type { MembershipChoice } from "@/lib/auth/memberships";
import { can as roleCan, type Permission, type Role } from "@/lib/auth/permissions";
import { FEATURE_KEYS, type FeatureKey } from "@/lib/plans/features";
import type { FarmOption } from "@/lib/farms/view";
import { useStored } from "@/lib/use-stored";

export type Me = {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** They've opened Fowlex from a phone's home screen before: no more nudges to add it. */
  onHomeScreen?: boolean;
  /** Their photo's address, if they set one (My account). */
  photo?: string | null;
};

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
  /** The business open: what the parts' client data is kept under (src/lib/queries). */
  businessId: string;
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
  /** Whether the business's plan (with anything switched for it) includes a feature. */
  allows: (feature: FeatureKey) => boolean;
  /** Whether Fowlex has paused a feature for every business (Settings → Features). */
  paused: (feature: FeatureKey) => boolean;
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
const EVERY_FEATURE: FeatureKey[] = FEATURE_KEYS;
const NONE_PAUSED: FeatureKey[] = [];

/** Who is signed in, what they can do, and the batch the pages look at (remembered per browser). */
export function WorkspaceProvider({
  me,
  businessId = "",
  farmName = "",
  farms = NO_FARMS,
  farmId = "",
  allFarms = false,
  canSeeAll = false,
  businesses = NO_BUSINESSES,
  batches,
  badges = NO_BADGES,
  features = EVERY_FEATURE,
  paused = NONE_PAUSED,
  children,
}: {
  me: Me;
  businessId?: string;
  farmName?: string;
  farms?: FarmOption[];
  farmId?: string;
  allFarms?: boolean;
  canSeeAll?: boolean;
  businesses?: MembershipChoice[];
  batches: BatchSummary[];
  badges?: Record<string, number>;
  /** What the business's plan includes; everything when not given. */
  features?: FeatureKey[];
  /** What Fowlex has paused for every business (never in `features`); none when not given. */
  paused?: FeatureKey[];
  children: React.ReactNode;
}) {
  const [chosen, setChosen] = useStored("fowlex_batch", "");
  const batch = batches.find((b) => b.id === chosen) ?? batches[0] ?? null;
  const value = React.useMemo<Workspace>(
    () => ({
      me,
      businessId,
      farmName,
      farms,
      farm: farms.find((f) => f.id === farmId) ?? null,
      allFarms,
      canSeeAll,
      businesses,
      can: (permission) => roleCan(me.role, permission),
      allows: (feature) => features.includes(feature),
      paused: (feature) => paused.includes(feature),
      batches,
      batch,
      setBatch: setChosen,
      badges,
    }),
    [
      me,
      businessId,
      farmName,
      farms,
      farmId,
      allFarms,
      canSeeAll,
      businesses,
      batches,
      batch,
      setChosen,
      badges,
      features,
      paused,
    ],
  );
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

/** The name the business goes by (its app name, else its business name); empty outside the dashboard. */
export function useBusinessName() {
  return React.useContext(WorkspaceContext)?.farmName ?? "";
}

/** The person's farms of the business; none outside the dashboard (no workspace). */
export function useFarms(): FarmOption[] {
  return React.useContext(WorkspaceContext)?.farms ?? [];
}

/** Whether the business's plan includes a feature; everything outside the dashboard (no workspace). */
export function useFeature(feature: FeatureKey) {
  return React.useContext(WorkspaceContext)?.allows(feature) ?? true;
}

export function useWorkspace() {
  const workspace = React.useContext(WorkspaceContext);
  if (!workspace) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return workspace;
}
