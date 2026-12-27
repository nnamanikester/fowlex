"use client";

import * as React from "react";
import { Plus, X } from "lucide-react";

/** The ticket's tags: removable chips and a box to add one. */
export function Tags({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [adding, setAdding] = React.useState(false);
  const [word, setWord] = React.useState("");
  return (
    <ul aria-label="Tags" className="flex flex-wrap items-center gap-1.5">
      {tags.map((tag) => (
        <li key={tag}>
          <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium text-fg">
            {tag}
            <button
              type="button"
              aria-label={`Remove the tag ${tag}`}
              onClick={() => onChange(tags.filter((x) => x !== tag))}
              className="focus-ring rounded-full text-fg-subtle hover:text-fg"
            >
              <X className="size-3" aria-hidden />
            </button>
          </span>
        </li>
      ))}
      <li>
        {adding ? (
          <input
            autoFocus
            aria-label="New tag"
            value={word}
            onChange={(e) => setWord(e.target.value)}
            onBlur={() => {
              setAdding(false);
              setWord("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && word.trim()) {
                e.preventDefault();
                onChange([...tags, word.trim()]);
                setWord("");
                setAdding(false);
              }
              if (e.key === "Escape") setAdding(false);
            }}
            className="focus-ring h-6 w-28 rounded-full border border-line bg-surface px-2 text-xs"
          />
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="focus-ring inline-flex items-center gap-0.5 rounded-full border border-dashed border-line-strong px-2 py-0.5 text-xs text-fg-muted hover:text-fg"
          >
            <Plus className="size-3" aria-hidden /> Tag
          </button>
        )}
      </li>
    </ul>
  );
}
