import type { Hold, Stuck } from "@/lib/offline/outbox";

/*
 * What a save the server said no to says, in plain words, and what can be done about it
 * (docs/offline.md, "When the server says no"). Nothing is ever dropped by itself: each can be
 * thrown away by hand.
 */
export type RefusalAction =
  /** Open the flow again with its answers filled in, to fix and send. */
  | "fix"
  /** Send it again over what's saved now (a change made elsewhere since). */
  | "keep-mine"
  /** Throw this one away and keep what's saved. */
  | "keep-saved"
  /** To the plans (an owner, when the plan has no room or doesn't include it). */
  | "plans"
  /** Send it again, going ahead despite what the server asked to check (over capacity, say). */
  | "send-anyway"
  | "discard";

export type Refusal = { title: string; detail: string; actions: RefusalAction[] };

const LIMITS = ["limit_reached", "feature_locked", "feature_paused"];

/** A refused save in plain words: what wasn't saved, why, and what can be done. */
export function refusalOf(stuck: Stuck, { owner = false }: { owner?: boolean } = {}): Refusal {
  const title = `${stuck.label} wasn't saved`;
  const { code, status } = stuck;
  if (code === "needs_confirmation") {
    const warnings = (stuck.details as { warnings?: { message?: string }[] } | undefined)?.warnings ?? [];
    const said = warnings.map((w) => w.message).filter(Boolean);
    return {
      title,
      detail: `${said.length ? said.join(" ") : "Fowlex asked to check it first."} Send it anyway, or throw it away.`,
      actions: ["send-anyway", "discard"],
    };
  }
  if (code === "stale" || (status === 409 && stuck.method === "PATCH"))
    return {
      title,
      detail: "It was changed on another phone since. Keep yours, or keep what's saved now.",
      actions: ["keep-mine", "keep-saved"],
    };
  if (status === 409) return { title, detail: stuck.message, actions: stuck.reopen ? ["fix", "discard"] : ["discard"] };
  if (code === "forbidden")
    return {
      title,
      detail: "Your role can't do this. It's kept here so you can show an owner, who can record it.",
      actions: ["discard"],
    };
  if (code && LIMITS.includes(code)) {
    const why =
      code === "limit_reached"
        ? "The plan has no room for another."
        : code === "feature_paused"
          ? "Fowlex has paused this for now."
          : "The plan doesn't include this.";
    const next =
      code === "feature_paused"
        ? ""
        : owner
          ? " Change the plan, then send it again."
          : " An owner can change the plan.";
    return {
      title,
      detail: `${why}${next}`,
      actions: owner && code !== "feature_paused" ? ["plans", "discard"] : ["discard"],
    };
  }
  if (status === 404) return { title, detail: "What it was for isn't on Fowlex any more.", actions: ["discard"] };
  // A mistake in the answers (400 and the rest): fixed in the flow, where there is one.
  return { title, detail: stuck.message, actions: stuck.reopen ? ["fix", "discard"] : ["discard"] };
}

/** Why nothing is going, when the outbox is holding everything. */
export function holdWords(hold: Hold, count: number): string | null {
  const them = count === 1 ? "It's" : "They're";
  if (hold === "read_only")
    return `The business can only look for now, so nothing sends until the subscription is paid. ${them} kept on this phone.`;
  if (hold === "signed_out")
    return `You've been signed out. Sign in again to send ${count === 1 ? "it" : "them"}. ${them} kept on this phone.`;
  return null;
}
