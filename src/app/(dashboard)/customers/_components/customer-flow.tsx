"use client";

import * as React from "react";
import { UserPlus } from "lucide-react";

import { TermsDays } from "./terms-days";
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
import { MoneyInput } from "@/components/ui/money-input";
import { type AuthError, asProblem } from "@/lib/auth/client";
import { newObjectId } from "@/lib/offline/object-id";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import {
  CUSTOMER_TYPE_LABELS,
  CUSTOMER_TYPES,
  type CustomerInput,
  type CustomerType,
  tidyName,
  validateCustomer,
} from "@/lib/customers/rules";
import type { CustomerView } from "@/lib/customers/service";
import { naira } from "@/lib/flows/words";
import { formatPhone, normalisePhone } from "@/lib/suppliers/rules";
import { cn } from "@/lib/utils";

type Step = "name" | "phone";
/** The kind of customer chosen last on this phone: the next one is usually the same. */
const KIND = "fowlex.customer.kind";

const kept = () => {
  try {
    const kind = window.localStorage.getItem(KIND);
    return CUSTOMER_TYPES.includes(kind as CustomerType) ? (kind as CustomerType) : null;
  } catch {
    return null;
  }
};

/** "They have 14 days to pay an invoice.", "They pay on delivery." */
export const termsWords = (days: number) =>
  days === 0 ? "They pay on delivery." : `They have ${days} day${days === 1 ? "" : "s"} to pay an invoice.`;

/**
 * Adds a customer in two screens (docs/flows.md, "Customers and suppliers"): their name, then their
 * phone with the sentence to confirm. Everything else (the kind, email, days to pay, the most they
 * may owe, the address and notes) is "More detail", or added on their page when it's needed.
 * Changing a customer already saved is the full form (`customer-sheet.tsx`).
 */
export function CustomerFlow({
  defaultTermsDays,
  prefill = {},
  onClose,
  onSaved,
}: {
  /** Settings' days to pay: a new customer's to start with. */
  defaultTermsDays: number;
  /** Added from a pick step: the name typed there, so it isn't asked again. */
  prefill?: Prefill;
  onClose: () => void;
  /** The customer, or with no signal the one kept on the phone (`queued`: its request id). */
  onSaved: (message: string, customer: CustomerView & Queued) => void;
}) {
  const [v, setV] = React.useState<CustomerInput>(() => ({
    name: typeof prefill.name === "string" ? prefill.name : "",
    type: kept() ?? "other",
    contactName: "",
    phone: "",
    email: "",
    address: "",
    creditLimitKobo: null,
    termsDays: defaultTermsDays,
    notes: "",
  }));
  const [more, setMore] = React.useState(false);
  // One id and one request for this customer: sent again (back online, a second tap), it's one.
  const [id] = React.useState(newObjectId);
  const [requestId] = useRequestId();
  const [tried, setTried] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [busy, setBusy] = React.useState(false);
  // A name given (typed in a pick step) isn't asked again; Back goes to where it was typed.
  const [askName, setAskName] = React.useState(() => !!validateCustomer(v).name);
  const ORDER: readonly Step[] = askName ? ["name", "phone"] : ["phone"];
  const flow = useFlow(ORDER);
  const set = <K extends keyof CustomerInput>(k: K, value: CustomerInput[K]) => {
    setFailure(null);
    setV((d) => ({ ...d, [k]: value }));
  };

  const errors = validateCustomer(v);
  const name = tidyName(v.name);
  // A mistake in "More detail" is said beside its field, and the detail opens to show it.
  const detailError = (["type", "email", "contactName", "address", "termsDays", "creditLimitKobo", "notes"] as const)
    .map((f) => errors[f])
    .find(Boolean);
  const blocker = flow.at === "name" ? errors.name : (errors.phone ?? detailError);
  const shown = (f: keyof CustomerInput) =>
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
      const sent = await sendOrKeep<CustomerView>(
        "/api/customers",
        { ...v, name, id },
        { requestId, label: `New customer: ${name}`, adds: { kind: "customer", name } },
      );
      try {
        window.localStorage.setItem(KIND, v.type);
      } catch {
        // Not kept: chosen again next time.
      }
      if (sent.queued)
        onSaved(`${name} is saved on this phone. It's sent when the signal is back.`, {
          ...v,
          name,
          id,
          phone: normalisePhone(v.phone) ?? "",
          status: "active",
          walkIn: false,
          queued: requestId,
        } as unknown as CustomerView & Queued);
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
    `Add ${name || "them"} as a customer${phone ? `, on ${formatPhone(phone)}` : ""}.`,
    termsWords(v.termsDays),
    v.creditLimitKobo ? `They may owe up to ${naira(v.creditLimitKobo)} at once.` : "",
    v.email.trim() && !errors.email ? `Invoices go to ${v.email.trim()}.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const problem = failure?.message ?? (tried ? blocker : undefined);
  return (
    <FlowSheet
      title="Add a customer"
      help={<HelpLink screen="sheet:customer" />}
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
              : {
                  label: `Add ${name}`,
                  onClick: () => void save(),
                  loading: busy,
                  icon: <UserPlus />,
                }
          }
        />
      }
    >
      {flow.at === "name" && (
        <Question title="What's the customer's name?" hint="A restaurant, a lounge, a hotel, a shop or a person.">
          <TextStep
            id="name"
            label="The customer's name"
            value={v.name}
            onChange={(name) => set("name", name)}
            onDone={next}
            placeholder="The Grill Lounge"
            maxLength={120}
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
                <legend className="mb-1.5 text-sm font-semibold text-fg">Kind of customer</legend>
                <div className="flex flex-wrap gap-2">
                  {CUSTOMER_TYPES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={v.type === t}
                      onClick={() => set("type", t)}
                      className={cn(
                        "focus-ring min-h-11 rounded-lg border px-3 text-sm font-semibold",
                        v.type === t ? "border-brand bg-brand-subtle text-fg" : "border-line text-fg",
                      )}
                    >
                      {CUSTOMER_TYPE_LABELS[t]}
                    </button>
                  ))}
                </div>
              </fieldset>
              <Field id="email" label="Email" error={shown("email")} hint="Invoices and statements go here">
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
              <TermsDays
                id="termsDays"
                label="Days they have to pay"
                value={v.termsDays}
                onChange={(d) => set("termsDays", d)}
                error={shown("termsDays")}
              />
              <Field
                id="creditLimitKobo"
                label="Most they may owe"
                error={shown("creditLimitKobo")}
                hint="Fowlex warns before an order takes them over it."
              >
                {(a11y) => (
                  <MoneyInput
                    {...a11y}
                    value={v.creditLimitKobo}
                    onChange={(k) => set("creditLimitKobo", k)}
                    placeholder="No limit"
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
              <Field id="address" label="Delivery address" error={shown("address")}>
                {(a11y) => (
                  <Input {...a11y} value={v.address} maxLength={300} onChange={(e) => set("address", e.target.value)} />
                )}
              </Field>
              <Field id="notes" label="Notes" error={shown("notes")} hint="Delivery days, who to call">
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
