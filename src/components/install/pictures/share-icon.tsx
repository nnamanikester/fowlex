import { stroke } from "./style";

/** iOS's Share: a box with an arrow up out of it. */
export function ShareIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} {...stroke}>
      <path d="M12 3.5v11" />
      <path d="M8.2 7.2 12 3.4l3.8 3.8" />
      <path d="M8.5 10H6.8A1.8 1.8 0 0 0 5 11.8v7.4A1.8 1.8 0 0 0 6.8 21h10.4a1.8 1.8 0 0 0 1.8-1.8v-7.4a1.8 1.8 0 0 0-1.8-1.8h-1.7" />
    </svg>
  );
}
