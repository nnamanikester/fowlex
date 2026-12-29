"use client";

import * as React from "react";

import { keepSnapshot, readSnapshot, type SnapshotKey } from "@/lib/offline/snapshots";
import type { Later } from "@/lib/use-later";

/**
 * A value on its way from the server (`useLaterState`), kept on the phone as it lands; when it
 * can't come (no signal), what this phone last saw of it instead, with when (`takenAt`). Failed
 * and never seen here, it stays failed.
 */
export function useKeptLater<T>(later: Later<T>, key: SnapshotKey): Later<T> & { takenAt?: string } {
  const id = JSON.stringify(key);
  const [kept, setKept] = React.useState<{ data: T; takenAt: string } | null>(null);
  const landed = later.state === "landed" ? later.value : undefined;
  const failed = later.state === "failed";
  React.useEffect(() => {
    const k = JSON.parse(id) as SnapshotKey;
    if (landed !== undefined) void keepSnapshot(k, landed);
    if (!failed) return;
    let gone = false;
    void readSnapshot<T>(k).then((s) => !gone && setKept(s));
    return () => {
      gone = true;
    };
  }, [landed, failed, id]);
  return later.state === "failed" && kept ? { state: "landed", value: kept.data, takenAt: kept.takenAt } : later;
}
