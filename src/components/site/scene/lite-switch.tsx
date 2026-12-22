"use client";

import { useSiteLevel } from "./level";

/**
 * Lite mode, visible and remembered: posters instead of 3D, for a slow phone or a small data plan.
 * A switch, not a setting buried in a menu (the Shopify "Boring" Edition's lesson).
 */
export function LiteSwitch() {
  const { lite, setLite } = useSiteLevel();
  return (
    <button type="button" className="s-lite" role="switch" aria-checked={lite} onClick={() => setLite(!lite)}>
      <span className="s-lite-track" aria-hidden>
        <span className="s-lite-thumb" />
      </span>
      Lite mode
      <span className="s-lite-hint">{lite ? "on: pictures instead of 3D" : "off"}</span>
    </button>
  );
}
