"use client";

import * as React from "react";
import { UserPlus } from "lucide-react";

import { BankAccountField, type BankState } from "@/components/bank-account-field";
import {
  ConfirmSentence,
  FlowBar,
  FlowSheet,
  MoreDetail,
  nextAction,
  Question,
  TextStep,
  useFlow,
} from "@/components/flow";
import type { Prefill, Queued } from "@/components/flow/frame";
import { Field } from "@/components/auth";
import { HelpLink } from "@/components/help/help-link";
import { Input, Textarea } from "@/components/ui/input";
import { type AuthError, asProblem } from "@/lib/auth/client";
import { newObjectId } from "@/lib/offline/object-id";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import {
  formatPhone,
  maskAccount,
  normalisePhone,
  SUPPLIES,
  SUPPLY_LABELS,
  type SupplierInput,
  tidyName,
  validateSupplier,
} from "@/lib/suppliers/rules";
import type { SupplierView } from "@/lib/suppliers/service";
import { cn } from "@/lib/utils";

type Step = "name" | "phone";

/** "day-old chicks, feed and transport". */
export const suppliesWords = (supplies: SupplierInput["supplies"]) => {
  const words = supplies.map((s) => (s === "services" ? "services" : SUPPLY_LABELS[s].toLowerCase()));
  // Three or more take a comma before the last "and": "chicks, drugs and vaccines, and services".
  if (words.length > 2) return `${words.slice(0, -1).join(", ")}, and ${words.at(-1)}`;
  return words.join(" and ");
};

/**
 * Adds a supplier in two screens (docs/flows.md, "Customers and suppliers"): their name, then their
 * phone with the sentence to confirm. What they supply, their bank account (to pay them through
 * Paystack), email, contact person, address and notes are "More detail", or added on their page
 * when it's needed. Changing a supplier already saved is the full form (`supplier-sheet.tsx`).
 */
export function SupplierFlow({
  prefill = {},
  onClose,
  onSaved,
}: {
  /** Added from a pick step: the name typed there (not asked again), and what they supply when the step knows. */
  prefill?: Prefill;
  onClose: () => void;
  /** The supplier, or with no signal the one kept on the phone (`queued`: its request id). */
  onSaved: (message: string, supplier: SupplierView & Queued) => void;
}) {
  const [v, setV] = React.useState<SupplierInput>(() => ({
    name: typeof prefill.name === "string" ? prefill.name : "",
    supplies: Array.isArray(prefill.supplies) ? (prefill.supplies as SupplierInput["supplies"]) : [],
    contactName: "",
    phone: "",
    email: "",
    address: "",
    notes: "",
    bank: null,
  }));
  const [bankState, setBankState] = React.useState<BankState>("empty");
  const [more, setMore] = React.useState(false);
  // One id and one request for this supplier: sent again (back online, a second tap), it's one.
  const [id] = React.useState(newObjectId);
  const [requestId] = useRequestId();
  const [tried, setTried] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [busy, setBusy] = React.useState(false);
  // A name given (typed in a pick step) isn't asked again; Back goes to where it was typed.
  const [askName, setAskName] = React.useState(() => !!validateSupplier(v).name);
  const ORDER: readonly Step[] = askName ? ["name", "phone"] : ["phone"];
  const flow = useFlow(ORDER);
  const set = <K extends keyof SupplierInput>(k: K, value: SupplierInput[K]) => {
    setFailure(null);
    setV((d) => ({ ...d, [k]: value }));
  };

  const errors = validateSupplier(v);
  const name = tidyName(v.name);
  const bankError =
    bankState === "unavailable"
      ? "The bank couldn't be reached to check this account. Tap Retry, or clear both fields to add it later."
      : bankState === "partial" || bankState === "not-found"
        ? "Finish the bank account so the bank can name it, or clear both fields."
        : bankState === "checking"
          ? "Wait for the bank to name the account."
          : undefined;
  // A mistake in "More detail" is said beside its field, and the detail opens to show it.
  const detailError =
    (["supplies", "email", "contactName", "address", "notes", "bank"] as const).map((f) => errors[f]).find(Boolean) ??
    bankError;
  const blocker = flow.at === "name" ? errors.name : (errors.phone ?? detailError);
  const shown = (f: keyof SupplierInput) =>
    (tried ? errors[f] : undefined) ?? (failure?.field === f ? failure.message : undefined);

  const next = () => {
    setTried(true);
    if (errors.name) return;
    setTried(false);
    flow.go("phone");
  };
  const save = async () => {
    setTried(true);
    if (blocker) {
      if (detailError && !errors.phone) setMore(true);
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      // With no signal it's kept on the phone under the id made here, so whatever asked for it can
      // use it now and be kept after it (docs/flows.md, "Added offline, used offline").
      const sent = await sendOrKeep<SupplierView>(
        "/api/suppliers",
        { ...v, name, id },
        { requestId, label: `New supplier: ${name}`, adds: { kind: "supplier", name } },
      );
      if (sent.queued)
        onSaved(`${name} is saved on this phone. It's sent when the signal is back.`, {
          ...v,
          name,
          id,
          phone: normalisePhone(v.phone) ?? "",
          archived: false,
          bank: null,
          queued: requestId,
        } as unknown as SupplierView & Queued);
      else onSaved(`${sent.result.name} added.`, sent.result);
    } catch (e) {
      const problem = asProblem(e);
      setFailure(problem);
      if (problem.field === "name") {
        setAskName(true);
        flow.go("name");
      } else if (problem.field && problem.field !== "phone") setMore(true);
    } finally {
      setBusy(false);
    }
  };

  const phone = normalisePhone(v.phone);
  const sentence = [
    `Add ${name || "them"} as a supplier${phone ? `, on ${formatPhone(phone)}` : ""}.`,
    v.supplies.length ? `They supply ${suppliesWords(v.supplies)}.` : "",
    v.bank ? `Pay them to ${v.bank.accountName}, ${v.bank.bankName} ${maskAccount(v.bank.accountNumber)}.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const problem = failure?.message ?? (tried ? blocker : undefined);
  return (
    <FlowSheet
      title="Add a supplier"
      help={<HelpLink screen="sheet:supplier" />}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={ORDER.length}
      step={flow.at}
      order={ORDER}
      bar={
        <FlowBar
          onBack={flow.back}
          busy={busy}
          problem={problem}
          primary={
            flow.at === "name"
              ? nextAction(next)
              : { label: `Add ${name}`, onClick: () => void save(), loading: busy, icon: <UserPlus /> }
          }
        />
      }
    >
      {flow.at === "name" && (
        <Question title="What's the supplier's name?" hint="A hatchery, a feed mill, a vet, a transporter.">
          <TextStep
            id="name"
            label="The supplier's name"
            value={v.name}
            onChange={(name) => set("name", name)}
            onDone={next}
            placeholder="Amo Byng hatchery"
            maxLength={80}
            autoComplete="organization"
            invalid={!!shown("name")}
          />
        </Question>
      )}

      {flow.at === "phone" && (
        <Question
          title={`${name}'s phone number?`}
          hint="To call them about orders. Leave it empty if you don't have it."
        >
          <div className="space-y-5">
            <TextStep
              id="phone"
              label="Phone number"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="0803 123 4567"
              value={v.phone}
              onChange={(phone) => set("phone", phone)}
              onDone={() => void save()}
              invalid={!!shown("phone")}
            />
            <ConfirmSentence>{sentence}</ConfirmSentence>
            <MoreDetail open={more} onOpenChange={setMore}>
              <fieldset className="min-w-0">
                <legend className="mb-1.5 text-sm font-semibold text-fg">What they supply</legend>
                <div className="flex flex-wrap gap-2">
                  {SUPPLIES.map((x) => {
                    const on = v.supplies.includes(x);
                    return (
                      <button
                        key={x}
                        type="button"
                        aria-pressed={on}
                        onClick={() => set("supplies", on ? v.supplies.filter((y) => y !== x) : [...v.supplies, x])}
                        className={cn(
                          "focus-ring min-h-11 rounded-lg border px-3 text-sm font-semibold",
                          on ? "border-brand bg-brand-subtle text-fg" : "border-line text-fg",
                        )}
                      >
                        {SUPPLY_LABELS[x]}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <fieldset className="min-w-0 space-y-2">
                <legend className="mb-1 text-sm font-semibold text-fg">Bank account, to pay them</legend>
                <p className="text-sm text-fg-muted">Add it to pay them from Fowlex through Paystack.</p>
                <BankAccountField
                  value={v.bank}
                  onChange={(bank) => set("bank", bank)}
                  onState={setBankState}
                  error={tried ? bankError : undefined}
                />
              </fieldset>
              <Field id="email" label="Email" error={shown("email")}>
                {(a11y) => (
                  <Input
                    {...a11y}
                    type="email"
                    autoComplete="email"
                    value={v.email}
                    onChange={(e) => set("email", e.target.value)}
                  />
                )}
              </Field>
              <Field id="contactName" label="Contact person" error={shown("contactName")}>
                {(a11y) => (
                  <Input
                    {...a11y}
                    value={v.contactName}
                    maxLength={120}
                    onChange={(e) => set("contactName", e.target.value)}
                  />
                )}
              </Field>
              <Field id="address" label="Address" error={shown("address")}>
                {(a11y) => (
                  <Input {...a11y} value={v.address} maxLength={300} onChange={(e) => set("address", e.target.value)} />
                )}
              </Field>
              <Field id="notes" label="Notes" error={shown("notes")} hint="Prices, delivery days">
                {(a11y) => (
                  <Textarea
                    {...a11y}
                    rows={2}
                    maxLength={500}
                    value={v.notes}
                    onChange={(e) => set("notes", e.target.value)}
                  />
                )}
              </Field>
            </MoreDetail>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
