import { stroke } from "./style";

/** Safari's tabs: two squares (in the toolbar, for context). */
export function TabsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} {...stroke}>
      <rect x="4" y="8" width="12" height="12" rx="2.5" />
      <path d="M8 5.5A1.5 1.5 0 0 1 9.5 4h9A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5" />
    </svg>
  );
}
