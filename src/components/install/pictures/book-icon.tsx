import { stroke } from "./style";

/** Safari's bookmarks: an open book (in the toolbar, for context). */
export function BookIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} {...stroke}>
      <path d="M12 6.5C10 5 7.5 4.5 4 4.8v13.4c3.5-.3 6 .2 8 1.7 2-1.5 4.5-2 8-1.7V4.8c-3.5-.3-6 .2-8 1.7Z" />
      <path d="M12 6.5v13.4" />
    </svg>
  );
}
