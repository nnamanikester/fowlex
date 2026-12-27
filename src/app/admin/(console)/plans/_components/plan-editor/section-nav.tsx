"use client";

import { SECTIONS } from "./helpers";

/** The editor's sections, on the widest screens. */
export function SectionNav() {
  return (
    <nav aria-label="Sections" className="hidden 2xl:block">
      <ul className="sticky top-24 space-y-1 text-sm">
        {SECTIONS.map((s) => (
          <li key={s.id}>
            <a
              href={`#${s.id}`}
              className="block rounded-md px-3 py-1.5 text-fg-muted hover:bg-surface-subtle hover:text-fg"
            >
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
