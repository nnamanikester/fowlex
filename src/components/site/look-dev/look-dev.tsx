"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

import { type Mood, MOODS } from "@/lib/3d/look";
import { SHOT_NAMES } from "@/lib/3d/shots";

import type { Shot, StageOptions } from "./scene";

// WebGL only in the browser: the scene never renders on the server.
const Scene = dynamic(() => import("./scene").then((m) => m.LookDevScene), { ssr: false });

const LABELS: Record<Mood, string> = { dawn: "Dawn", noon: "Noon", golden: "Golden hour", night: "Night" };

/** The look-dev workbench: one scene, a mood and a shot to pick, and the frame rate. */
export function LookDev({
  mood: initialMood,
  shot: initialShot,
  flock,
  stage,
  chrome = true,
}: {
  mood: Mood;
  shot: Shot;
  flock: number;
  stage?: StageOptions;
  chrome?: boolean;
}) {
  const [mood, setMood] = useState(initialMood);
  const [shot, setShot] = useState(initialShot);
  const [fps, setFps] = useState<number | null>(null);
  return (
    <div className="fixed inset-0 bg-charcoal">
      <Scene mood={mood} shot={shot} flock={flock} stage={stage} onFps={setFps} />
      {chrome && (
        <div className="absolute left-3 top-3 flex flex-wrap items-center gap-2 rounded-lg bg-charcoal/70 p-2 text-sm text-nav-fg">
          <div role="group" aria-label="Time of day" className="flex gap-1">
            {MOODS.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={m === mood}
                onClick={() => setMood(m)}
                className="rounded px-2 py-1 aria-pressed:bg-white/20"
              >
                {LABELS[m]}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Shot" className="flex gap-1">
            {SHOT_NAMES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={s === shot}
                onClick={() => setShot(s)}
                className="rounded px-2 py-1 capitalize aria-pressed:bg-white/20"
              >
                {s}
              </button>
            ))}
          </div>
          <span aria-live="polite" className="tabular-nums">
            {fps === null ? "Loading…" : `${fps} fps`}
          </span>
        </div>
      )}
    </div>
  );
}
