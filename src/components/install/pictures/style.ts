/** How the pictures draw: the icons' stroke, and the quiet pieces of the phone. */
export const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.9,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** A quiet piece of the phone around the control (an address bar, a menu row). */
export const quiet = "text-fg-subtle/70";
