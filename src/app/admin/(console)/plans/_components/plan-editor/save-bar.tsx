"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Save and Cancel, sliding up once there's something to save. */
export function SaveBar({
  dirty,
  editing,
  checking,
  onCancel,
  onSave,
}: {
  dirty: boolean;
  editing: boolean;
  checking: boolean;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <div
      // Only once there's something to save: it slides up from the bottom, and goes again.
      inert={!dirty}
      aria-hidden={!dirty}
      className={cn(
        "sticky bottom-3 z-20 rounded-xl border border-line bg-surface/95 shadow-pop backdrop-blur transition duration-200",
        dirty ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <p className="text-sm text-fg-muted" aria-live="polite">
          {editing ? "Unsaved changes." : "Ready to add when you are."}
        </p>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={onSave} loading={checking}>
            {editing ? "Save" : "Add the plan"}
          </Button>
        </div>
      </div>
    </div>
  );
}
