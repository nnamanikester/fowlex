"use client";

import * as React from "react";

import { useSiteLevel } from "./level";
import type { Level } from "@/lib/site/tier";

type SceneModule = { default: React.ComponentType<{ level: Level }> };

/**
 * Where a 3D scene goes (9.10). The poster is always drawn, by the server, with the words in HTML
 * beside it, so the page reads and paints with no script and the largest paint is never the canvas.
 * At level 2 or more, and only once the slot is near the screen, the scene's module is fetched (so
 * three.js is never downloaded at level 0 or 1) and drawn over the poster; far from the screen it's
 * dropped again, so only the scene in view and its neighbours stay loaded. Level 1's sequence
 * (9.14) goes where `sequence` says, else the poster stays.
 */
export function SceneSlot({
  poster,
  load,
  sequence,
  keepPoster = false,
  className = "",
}: {
  poster: React.ReactNode;
  load: () => Promise<SceneModule>;
  sequence?: React.ReactNode;
  /** Leave the poster under the scene (the hero fades its scene out to reveal it). */
  keepPoster?: boolean;
  className?: string;
}) {
  const { level } = useSiteLevel();
  const root = React.useRef<HTMLDivElement>(null);
  const [near, setNear] = React.useState(false);
  const [Scene, setScene] = React.useState<SceneModule["default"] | null>(null);

  React.useEffect(() => {
    if (level < 2 || !root.current || typeof IntersectionObserver === "undefined") return;
    // A screen and a half either side: loaded before it arrives, dropped once well past.
    const watch = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: "150% 0px" });
    watch.observe(root.current);
    return () => watch.disconnect();
  }, [level]);

  React.useEffect(() => {
    if (!near || level < 2) return;
    let live = true;
    load().then((m) => live && setScene(() => m.default));
    return () => {
      live = false;
    };
  }, [near, level, load]);

  const show3d = level >= 2 && near && Scene;
  return (
    <div ref={root} className={`s-scene-slot ${className}`} data-level={level}>
      <div className="s-scene-poster" data-hidden={show3d && !keepPoster ? "" : undefined}>
        {level === 1 && sequence ? sequence : poster}
      </div>
      {show3d && (
        <div className="s-scene-canvas" aria-hidden>
          <Scene level={level} />
        </div>
      )}
    </div>
  );
}
