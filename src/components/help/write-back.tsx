"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { apiRequest, asProblem } from "@/lib/auth/client";

/** Fired when this person has read Fowlex's replies: the Help menu's badge clears. */
export const SEEN_EVENT = "fowlex:support-seen";

/**
 * Writing back in a conversation with Fowlex, under it: it goes to the same person at Fowlex, and
 * the conversation is open again until they answer.
 */
export function WriteBack({ id, resolved }: { id: string; resolved: boolean }) {
  const router = useRouter();
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const fieldId = React.useId();
  return (
    <form
      noValidate
      className="space-y-2 border-t border-line bg-surface-subtle/60 px-4 py-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setProblem(null);
        try {
          await apiRequest(`/api/help/support/${id}`, "POST", { message: text });
          setText("");
          router.refresh();
        } catch (err) {
          setProblem(asProblem(err).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor={fieldId} className="text-sm font-semibold text-fg">
        {resolved ? "Still need help? Write back and we'll open it again" : "Write back"}
      </label>
      <Textarea id={fieldId} rows={2} value={text} onChange={(e) => setText(e.target.value)} />
      {problem && <FormAlert title={problem} />}
      <div className="flex justify-end">
        <Button type="submit" size="sm" loading={busy} disabled={!text.trim()}>
          <Send className="size-4" aria-hidden /> Send
        </Button>
      </div>
    </form>
  );
}

/** Marks Fowlex's replies read once the person has seen this page, and tells the Help menu. */
export function MarkSeen({ unread }: { unread: number }) {
  React.useEffect(() => {
    if (!unread) return;
    void apiRequest("/api/help/support/unread", "POST")
      .then(() => window.dispatchEvent(new Event(SEEN_EVENT)))
      .catch(() => undefined);
  }, [unread]);
  return null;
}
