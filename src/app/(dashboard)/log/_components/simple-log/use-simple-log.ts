"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { type FeedStock, type SupplyStock } from "../log-form";
import { useFlows } from "@/components/flow/frame";
import { type AuthError } from "@/lib/auth/client";
import type { BatchView } from "@/lib/batches/service";
import type { HealthView } from "@/lib/health/service";
import { useWaiting } from "@/components/offline/on-this-phone";
import { useBatchesOnPhone } from "@/components/offline/use-batches-on-phone";
import { LOGS } from "@/lib/logs/offline";
import { type BagMark } from "@/lib/logs/rules";
import type { LogView } from "@/lib/logs/service";
import { useWorkspace } from "@/lib/workspace";

import { type Logged, type Period, type Step, newRequestId } from "./helpers";

export type SimpleLogProps = {
  batches: BatchView[];
  logged: Logged[];
  marks: BagMark[];
  feeds: FeedStock[];
  /** Health records, so the vaccines already given aren't asked about. */
  health?: HealthView[];
  /** What else the store holds that a log can use (not feed, not chicks). */
  stock?: SupplyStock[];
  today: string;
};

/** The simple log's answers so far, the step it's on, and the logs waiting on this phone. */
export function useSimpleLog({
  batches: fromServer,
  logged,
  marks,
  feeds,
  health = [],
  stock = [],
  today,
}: SimpleLogProps) {
  const router = useRouter();
  // Batches placed on this phone with no signal can be logged at once, the log waiting behind them.
  const batches = useBatchesOnPhone(fromServer, today);
  const { batch: chosen } = useWorkspace();
  const first = batches.find((b) => b.id === chosen?.id) ?? (batches.length === 1 ? batches[0] : undefined);
  const [batchId, setBatchId] = React.useState(first?.id ?? "");
  const [period, setPeriod] = React.useState<Period | null>(null);
  const [normal, setNormal] = React.useState<boolean | null>(null);
  const [deaths, setDeaths] = React.useState(0);
  const [sick, setSick] = React.useState(0);
  const [culls, setCulls] = React.useState(0);
  const [eggTrays, setEggTrays] = React.useState(0);
  const [eggsLoose, setEggsLoose] = React.useState(0);
  const [cracked, setCracked] = React.useState(0);
  const [opened, setOpened] = React.useState(0);
  const [startLevel, setStartLevel] = React.useState<number | null>(null);
  const [level, setLevel] = React.useState<number | null>(null);
  const [notes, setNotes] = React.useState("");
  // Each vaccine due: given or not, as answered.
  const [given, setGiven] = React.useState<Record<string, boolean>>({});
  // How many vials (or bottles) of each given: one unless they say more.
  const [vials, setVials] = React.useState<Record<string, number>>({});
  // Medicine given (drugs or vitamins), from the store or typed by name.
  const [medAny, setMedAny] = React.useState<boolean | null>(null);
  const [medQty, setMedQty] = React.useState<Record<string, number>>({});
  const [medPart, setMedPart] = React.useState<Record<string, number>>({});
  const [medOther, setMedOther] = React.useState("");
  const [usedAny, setUsedAny] = React.useState<boolean | null>(null);
  const [usedQty, setUsedQty] = React.useState<Record<string, number>>({});
  // For things kept in bags: how much of another bag was used, besides the full bags.
  const [usedPart, setUsedPart] = React.useState<Record<string, number>>({});
  const [weighed, setWeighed] = React.useState<boolean | null>(null);
  const [weightKg, setWeightKg] = React.useState("");
  // Asked first, so nobody logs the wrong batch (the one chosen in the sidebar is ticked); with one
  // batch growing, it's that one.
  const firstStep: Step = batches.length > 1 ? "batch" : "period";
  const [at, setAt] = React.useState<Step>(firstStep);
  // Medicine, other things used, a weight and a note: asked when something happened, or when asked for.
  const [more, setMore] = React.useState(false);
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [done, setDone] = React.useState<{ summary: string[]; offline: boolean; requestId?: string } | null>(null);
  const [requestId, setRequestId] = React.useState(newRequestId);
  // Logs saved here since the page loaded, so the next one knows them at once.
  const [savedHere, setSavedHere] = React.useState<LogView[]>([]);
  const flows = useFlows();
  // Logs waiting on this phone: a second one for the same batch and day changes the first.
  const waitingLogs = useWaiting(LOGS);
  return {
    batches,
    logged,
    marks,
    feeds,
    health,
    stock,
    today,
    router,
    chosen,
    first,
    batchId,
    setBatchId,
    period,
    setPeriod,
    normal,
    setNormal,
    deaths,
    setDeaths,
    sick,
    setSick,
    culls,
    setCulls,
    eggTrays,
    setEggTrays,
    eggsLoose,
    setEggsLoose,
    cracked,
    setCracked,
    opened,
    setOpened,
    startLevel,
    setStartLevel,
    level,
    setLevel,
    notes,
    setNotes,
    given,
    setGiven,
    vials,
    setVials,
    medAny,
    setMedAny,
    medQty,
    setMedQty,
    medPart,
    setMedPart,
    medOther,
    setMedOther,
    usedAny,
    setUsedAny,
    usedQty,
    setUsedQty,
    usedPart,
    setUsedPart,
    weighed,
    setWeighed,
    weightKg,
    setWeightKg,
    firstStep,
    at,
    setAt,
    more,
    setMore,
    tried,
    setTried,
    busy,
    setBusy,
    failure,
    setFailure,
    done,
    setDone,
    requestId,
    setRequestId,
    savedHere,
    setSavedHere,
    flows,
    waitingLogs,
  };
}

export type SimpleLogState = ReturnType<typeof useSimpleLog>;
