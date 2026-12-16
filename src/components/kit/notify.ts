"use client";

import { toast } from "sonner";

/** How long a toast that can be undone stays: long enough to read and reach the button. */
export const UNDO_MS = 8000;

/**
 * Says a change is done, in the past tense ("Subscription paused"), with Undo when the change can be
 * taken back safely (`undo`). Never for money that has moved: that's a reversing entry, not an undo.
 * Undo's own failure says so, in words.
 */
export function done(
  message: string,
  { undo, description }: { undo?: () => Promise<unknown> | void; description?: string } = {},
) {
  return toast.success(message, {
    description,
    duration: undo ? UNDO_MS : undefined,
    action: undo
      ? {
          label: "Undo",
          onClick: () => {
            void Promise.resolve()
              .then(undo)
              .then(
                () => toast.success("Undone"),
                () => toast.error("That couldn't be undone. Try it from the page."),
              );
          },
        }
      : undefined,
  });
}
