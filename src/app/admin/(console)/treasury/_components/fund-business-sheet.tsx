"use client";

import * as React from "react";

import { Field } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { Input, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { authRequest } from "@/lib/auth/client";
import { formatNaira } from "@/lib/money";
import { cn } from "@/lib/utils";

/** The longest message to the owner (src/lib/wallets/funding.ts MESSAGE_MAX). */
const MESSAGE_MAX = 300;

const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

type Business = { id: string; name: string };
type Hit = { kind: string; id: string; label: string; hint: string };

/**
 * Funds a business's wallet from Fowlex's own money (wallet.fund, src/lib/wallets/funding.ts): the
 * amount, why (at least ten characters, in the audit log) and the business's name typed. From the
 * business page's Wallet tab the business is known; from Treasury it's found by name first. One
 * key per sheet, so a double click funds once.
 */
export function FundBusinessSheet({
  open,
  business = null,
  roomKobo = null,
  onClose,
  onDone,
}: {
  open: boolean;
  /** The business, when the sheet opens from its page; null to find one (Treasury). */
  business?: Business | null;
  /** The most Fowlex can give now (ours, less what's set aside), when known. */
  roomKobo?: number | null;
  onClose: () => void;
  onDone: (funded: { amountKobo: number; business: Business }) => Promise<void> | void;
}) {
  const [amount, setAmount] = React.useState<number | null>(null);
  const [message, setMessage] = React.useState("");
  const [chosen, setChosen] = React.useState<Business | null>(business);
  const [key, setKey] = React.useState(newKey);
  const target = business ?? chosen;
  const room = roomKobo == null ? null : Math.max(0, roomKobo);
  const tooMuch = room != null && amount != null && amount > room;

  // Each opening starts afresh (reset while rendering, not in an effect).
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setAmount(null);
      setMessage("");
      setChosen(business);
      setKey(newKey());
    }
  }

  return (
    <ConfirmSheet
      open={open}
      onClose={onClose}
      title={target ? `Fund ${target.name}'s wallet` : "Fund a business's wallet"}
      consequences={[
        "The money comes from Fowlex's own: the platform wallet doesn't change, and Fowlex's own falls by the amount.",
        "It's the business's at once, to spend from the wallet or withdraw, like any other money there.",
        "Its owners are emailed, and its activity log says Fowlex added it, with your message when you give one.",
      ]}
      reasonHint="Private: kept in the audit log with your name. The owners never see it."
      confirmLabel={amount ? `Add ${formatNaira(amount)}` : "Add the money"}
      typeToConfirm={target?.name}
      ready={!!target && !!amount && !tooMuch}
      notReadyReason={
        !target
          ? "Choose the business first."
          : tooMuch
            ? `At most ${formatNaira(room!)} can be given now.`
            : "Enter the amount."
      }
      onConfirm={async (reason) => {
        const amountKobo = amount!;
        await authRequest(`/api/businesses/${target!.id}/wallet`, "POST", {
          key,
          amountKobo,
          reason,
          confirm: target!.name,
          ...(message.trim() && { message: message.trim() }),
        });
        await onDone({ amountKobo, business: target! });
      }}
    >
      {!business && <BusinessPicker chosen={chosen} onChoose={setChosen} />}
      <Field
        id="fund-amount"
        label="Amount"
        hint={room != null ? `At most ${formatNaira(room)} now: Fowlex's own, less what's on its way out.` : undefined}
        error={tooMuch ? "That's more than Fowlex's own money now." : undefined}
      >
        {(a11y) => <MoneyInput {...a11y} value={amount} onChange={setAmount} />}
      </Field>
      <Field
        id="fund-message"
        label="Message to the owner (optional)"
        hint={`In their email and activity log. ${MESSAGE_MAX - message.length} characters left.`}
      >
        {(a11y) => (
          <Textarea
            {...a11y}
            rows={2}
            maxLength={MESSAGE_MAX}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Sorry for Monday's outage: this is on us."
          />
        )}
      </Field>
    </ConfirmSheet>
  );
}

/** Finds the business by name, short name or an owner's email (the console's search). */
function BusinessPicker({ chosen, onChoose }: { chosen: Business | null; onChoose: (b: Business | null) => void }) {
  const [q, setQ] = React.useState("");
  const [hits, setHits] = React.useState<Hit[]>([]);
  React.useEffect(() => {
    if (q.trim().length < 2) return;
    let live = true;
    const t = setTimeout(() => {
      authRequest<{ results: Hit[] }>(`/api/search?q=${encodeURIComponent(q.trim())}`, "GET")
        .then((r) => live && setHits(r.results.filter((h) => h.kind === "business")))
        .catch(() => live && setHits([]));
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);
  const shown = q.trim().length < 2 ? [] : hits;

  if (chosen)
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
        <span className="min-w-0 truncate font-semibold text-fg">{chosen.name}</span>
        <button
          type="button"
          onClick={() => onChoose(null)}
          className="focus-ring shrink-0 rounded text-sm font-semibold text-brand-fg underline-offset-4 hover:underline"
        >
          Change
        </button>
      </div>
    );
  return (
    <div className="space-y-2">
      <Field id="fund-business" label="Business" hint="Its name, short name or an owner's email.">
        {(a11y) => <Input {...a11y} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />}
      </Field>
      {shown.length > 0 && (
        <ul aria-label="Businesses found" className="divide-y divide-line rounded-xl border border-line bg-surface">
          {shown.map((h) => (
            <li key={h.id}>
              <button
                type="button"
                onClick={() => onChoose({ id: h.id, name: h.label })}
                className={cn("focus-ring w-full px-4 py-2.5 text-left text-sm hover:bg-surface-subtle")}
              >
                <span className="block font-semibold text-fg">{h.label}</span>
                {h.hint && <span className="block text-xs text-fg-muted">{h.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
