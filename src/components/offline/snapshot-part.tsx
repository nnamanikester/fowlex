"use client";

import * as React from "react";

import { useOnline } from "@/lib/offline/online";
import { keepSnapshot, readSnapshot, type Snapshot, type SnapshotKey } from "@/lib/offline/snapshots";
import { AsOf } from "./as-of";

/**
 * A part that's needed offline (docs/offline.md, "Snapshots"): the same view draws the server's
 * data with a signal and what this phone last saw without one, saying "As of 09:14". `live` is the
 * server's data and `at` when the server read it (a page kept on the phone carries its old data, so
 * the newer of it and the snapshot wins). Never seen on this phone: a calm note in its place.
 */
export function Snapshotted<T>({
  snapshot,
  live,
  at,
  quiet = false,
  children,
}: {
  snapshot: SnapshotKey;
  live?: T;
  at?: string;
  /** Says nothing of when (a tile in a grid, with "As of" said once for the page). */
  quiet?: boolean;
  children: (data: T) => React.ReactNode;
}) {
  const online = useOnline();
  const id = JSON.stringify(snapshot);
  const [kept, setKept] = React.useState<Snapshot<T> | null | undefined>(undefined);
  React.useEffect(() => {
    let gone = false;
    const key = JSON.parse(id) as SnapshotKey;
    if (live !== undefined && online) void keepSnapshot(key, live, at ? { takenAt: at } : {});
    readSnapshot<T>(key).then((s) => !gone && setKept(s));
    return () => {
      gone = true;
    };
  }, [id, live, at, online]);
  const fromServer = live !== undefined ? { data: live, takenAt: at ?? null } : null;
  const shown =
    fromServer && (!kept || !fromServer.takenAt || fromServer.takenAt >= kept.takenAt) ? fromServer : (kept ?? null);
  if (!shown)
    return kept === undefined || quiet ? null : (
      <p className="rounded-xl border border-dashed border-border p-4 text-sm text-fg-muted">
        Not seen on this phone yet. It shows once you&apos;re online.
      </p>
    );
  return (
    <>
      {!online && !quiet && shown.takenAt && <AsOf takenAt={shown.takenAt} className="mb-1.5" />}
      {children(shown.data)}
    </>
  );
}
