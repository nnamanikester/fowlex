import { stroke } from "./style";

/** Install app on Android: a phone with an arrow down into it. */
export function InstallIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} {...stroke}>
      <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
      <path d="M12 7.5v7M9 11.8l3 3 3-3" />
    </svg>
  );
}
