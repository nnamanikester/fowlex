"use client";

import * as React from "react";

import { chooseLevel, type Level, LITE_KEY, readSignals, setLevel } from "@/lib/site/tier";

type LevelState = {
  /** The level this visit gets; 0 until the browser has been read (the server always draws the poster). */
  level: Level;
  /** Whether the browser has been read yet. */
  ready: boolean;
  /** Lite mode, chosen by the visitor (or forced by Data Saver, reduced motion and the like). */
  lite: boolean;
  setLite: (on: boolean) => void;
};

const Ctx = React.createContext<LevelState>({ level: 0, ready: false, lite: false, setLite: () => {} });

/** How much 3D this visit gets (9.10), read once the page is on screen, and Lite mode's switch. */
export function SiteLevelProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<{ level: Level; ready: boolean; lite: boolean }>({
    level: 0,
    ready: false,
    lite: false,
  });
  React.useEffect(() => {
    const read = (first = false) => {
      const signals = readSignals(window);
      // The inline script already chose before the first paint: keep its level, so nothing moves.
      const level = (first ? setLevel(document) : null) ?? chooseLevel(signals);
      document.documentElement.dataset.level = String(level);
      setState({ level, ready: true, lite: signals.lite });
    };
    read(true);
    // Turning on reduced motion mid-visit drops to the poster at once.
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const change = () => read();
    motion?.addEventListener?.("change", change);
    return () => motion?.removeEventListener?.("change", change);
  }, []);
  const setLite = React.useCallback((on: boolean) => {
    try {
      if (on) localStorage.setItem(LITE_KEY, "1");
      else localStorage.removeItem(LITE_KEY);
    } catch {
      // Not remembered: it still applies for this page.
    }
    setState(() => {
      const level = chooseLevel({ ...readSignals(window), lite: on });
      document.documentElement.dataset.level = String(level);
      return { level, ready: true, lite: on };
    });
  }, []);
  const value = React.useMemo(() => ({ ...state, setLite }), [state, setLite]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useSiteLevel = () => React.useContext(Ctx);
