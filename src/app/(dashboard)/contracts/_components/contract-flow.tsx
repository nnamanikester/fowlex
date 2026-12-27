"use client";

import * as React from "react";
import { CalendarDays, CircleCheck } from "lucide-react";

import { PricingSwitch } from "../../sales/_components/sale-parts";
import { TermsDays } from "../../customers/_components/terms-days";
import {
  AmountStep,
  Choice,
  ChoiceStep,
  ConfirmSentence,
  FlowBar,
  FlowSheet,
  MoreDetail,
  nextAction,
  PickStep,
  Question,
  useAdded,
  useFlow,
} from "@/components/flow";
import { Stagger } from "@/components/onboarding/motion";
import { Field } from "@/components/auth";
import { HelpLink } from "@/components/help/help-link";
import { Button } from "@/components/ui/button";
import { FileDrop } from "@/components/ui/file-drop";
import { Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { type AuthError, asProblem } from "@/lib/auth/client";
import type { Queued } from "@/components/flow/frame";
import { newObjectId } from "@/lib/offline/object-id";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import {
  type ContractInput,
  DELIVERY_EVERY,
  DELIVERY_LABELS,
  type DeliveryEvery,
  endAfter,
  type MinPer,
  PER_UNIT,
  type Pricing,
  type Terms,
  validateContract,
} from "@/lib/contracts/rules";
import type { ContractView, TemplateView, UsualTerms } from "@/lib/contracts/service";
import { dayWords, naira, unbroken } from "@/lib/flows/words";
import { uploadReceipt } from "@/lib/upload-client";

type Step = "who" | "price" | "often" | "long" | "confirm";
/** `queued`: added in this flow with no signal, and still on the phone. */
type CustomerOption = { id: string; name: string; termsDays: number; queued?: string };
const LENGTHS = [3, 6, 12];

/** "₦3,200 a kg". */
const priceWords = (kobo: number, pricing: Pricing) => `${naira(kobo)} ${PER_UNIT[pricing]}`;
/** "every week", "when they order". */
const oftenWords = (every: DeliveryEvery) => DELIVERY_LABELS[every].toLowerCase();

/**
 * Writes a contract one question a screen (docs/flows.md, "Contracts"): the customer, the price (the
 * last contract's, or a template's, a tap), how often they take birds, and how long, then the
 * sentence and Make it active. When it starts, the fewest birds, days to pay, the review date, the
 * signed copy, notes and keeping it as a template are "More detail"; so is saving it as a draft.
 * Changing a contract already written, ending or deleting one is the full form (`contract-sheet.tsx`).
 */
export function ContractFlow({
  customers: given,
  customerId,
  templates,
  usual = null,
  today,
  onClose,
  onSaved,
}: {
  customers: CustomerOption[];
  /** Writing one for this customer (from their page): whose isn't asked. */
  customerId?: string;
  templates: TemplateView[];
  /** The last contract's terms: what a new one usually is. */
  usual?: UsualTerms | null;
  today: string;
  onClose: () => void;
  /** The contract, or with no signal the one kept on the phone (`queued`). */
  onSaved: (message: string, contract: ContractView & Queued) => void;
}) {
  // A customer added from the first question is chosen at once.
  const [customers, keepAdded] = useAdded(given);
  const known = customers.find((c) => c.id === customerId);
  const [v, setV] = React.useState<ContractInput>(() => ({
    customerId: customerId ?? "",
    pricing: usual?.pricing ?? "perKg",
    priceKobo: usual?.priceKobo ?? Number.NaN,
    minBirds: usual?.minBirds ?? null,
    minPer: usual?.minPer ?? "week",
    deliveryEvery: usual?.deliveryEvery ?? "weekly",
    termsDays: known?.termsDays ?? usual?.termsDays ?? 14,
    startDate: today,
    endDate: endAfter(today, usual?.months ?? 12),
    reviewOn: null,
    notes: "",
    document: null,
  }));
  /** The length in months, or null for an end day of their own. */
  const [months, setMonths] = React.useState<number | null>(usual?.months ?? 12);
  const [otherEnd, setOtherEnd] = React.useState(false);
  const [files, setFiles] = React.useState<File[]>([]);
  const [template, setTemplate] = React.useState({ on: false, name: "" });
  // One id and one request for this contract: sent again (back online, a second tap), it's one.
  const [id] = React.useState(newObjectId);
  const [requestId] = useRequestId();
  const [more, setMore] = React.useState(false);
  const [tried, setTried] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [busy, setBusy] = React.useState<"activate" | "draft" | null>(null);
  const order: Step[] = [...(customerId ? [] : (["who"] as const)), "price", "often", "long", "confirm"];
  const flow = useFlow(order);
  const set = <K extends keyof ContractInput>(k: K, value: ContractInput[K]) => {
    setFailure(null);
    setV((d) => ({ ...d, [k]: value }));
  };
  const customer = customers.find((c) => c.id === v.customerId);

  /** A template or the last contract, a tap: every term it holds, from the same start. */
  const [picked, setPicked] = React.useState<string | null>(usual ? "usual" : null);
  const startFrom = (key: string, t: Terms & { months: number }) => {
    setPicked(key);
    setFailure(null);
    setMonths(t.months);
    setOtherEnd(false);
    setV((d) => ({
      ...d,
      pricing: t.pricing,
      priceKobo: t.priceKobo,
      minBirds: t.minBirds,
      minPer: t.minPer,
      deliveryEvery: t.deliveryEvery,
      termsDays: t.termsDays,
      endDate: endAfter(d.startDate, t.months),
    }));
  };
  const same = (t: Terms & { months: number }) =>
    t.pricing === v.pricing &&
    t.priceKobo === v.priceKobo &&
    t.deliveryEvery === v.deliveryEvery &&
    !otherEnd &&
    months === t.months;

  const errors = validateContract({ ...v, priceKobo: Number.isFinite(v.priceKobo) ? v.priceKobo : undefined });
  const detailError = (["startDate", "minBirds", "termsDays", "reviewOn", "notes", "document"] as const)
    .map((f) => errors[f])
    .find(Boolean);
  const templateError = template.on && !template.name.trim() ? "Name the template, or turn it off." : undefined;
  const blocker: Partial<Record<Step, string>> = {
    price: errors.priceKobo ? "Type the price you agreed." : undefined,
    long: errors.endDate,
    confirm: detailError ?? templateError ?? errors.endDate,
  };
  const go = (step: Step) => {
    setTried(false);
    setFailure(null);
    flow.go(step);
  };
  const next = () => {
    setTried(true);
    if (blocker[flow.at]) return;
    go(order[flow.index + 1]);
  };
  const back = flow.back
    ? () => {
        setTried(false);
        setFailure(null);
        flow.back!();
      }
    : null;

  const save = async (activate: boolean) => {
    setTried(true);
    if (blocker.confirm) return setMore(true);
    setBusy(activate ? "activate" : "draft");
    setFailure(null);
    try {
      // A file goes up only with a signal; everything else can wait on the phone.
      if (files[0] && navigator.onLine === false) {
        setFailure({
          status: 0,
          code: "network",
          message: "The signed copy needs a signal. Save without it, and add it on the contract later.",
        });
        setMore(true);
        return;
      }
      const document = files[0] ? await uploadReceipt(files[0]) : v.document;
      // With no signal, or for a customer added here that's still on the phone, it's kept after them
      // and sent when they're in (docs/flows.md, "Added offline, used offline").
      const sent = await sendOrKeep<ContractView>(
        "/api/contracts",
        {
          ...v,
          id,
          document,
          notes: v.notes.trim(),
          activate,
          ...(template.on && template.name.trim() && { saveAsTemplate: template.name.trim() }),
        },
        {
          requestId,
          label: `The contract for ${customer?.name ?? "them"}`,
          after: [customer?.queued && { requestId: customer.queued, field: "customerId" }],
        },
      );
      if (sent.queued)
        return onSaved(
          `The contract for ${customer?.name ?? "them"} is saved on this phone. It's sent when the signal is back.`,
          {
            ...v,
            id,
            customerName: customer?.name ?? "",
            queued: requestId,
          } as unknown as ContractView & Queued,
        );
      const saved = sent.result;
      onSaved(
        activate
          ? `${saved.number} is active: ${saved.customerName}'s orders use its price.`
          : `${saved.number} saved as a draft.`,
        saved,
      );
    } catch (e) {
      const problem = asProblem(e);
      setFailure(problem);
      if (problem.field === "priceKobo") flow.go("price");
      else if (problem.field && problem.field !== "customerId") setMore(true);
    } finally {
      setBusy(null);
    }
  };

  const price = Number.isFinite(v.priceKobo) ? v.priceKobo : null;
  const length = months ? `for ${months} months` : `until ${dayWords(v.endDate, today)}`;
  const sentence = [
    `${customer?.name ?? "They"} buy${customer ? "s" : ""} at ${price ? priceWords(price, v.pricing) : "the price"}, delivered ${oftenWords(v.deliveryEvery)}, ${length}: ${dayWords(v.startDate, today)} to ${dayWords(v.endDate, today)}.`,
    v.minBirds ? `At least ${v.minBirds.toLocaleString("en-NG")} birds a ${v.minPer}.` : "",
    v.termsDays === 0 ? "They pay on delivery." : `Each invoice is due in ${v.termsDays} days.`,
  ]
    .filter(Boolean)
    .join(" ");

  const problem = failure?.message ?? (tried ? blocker[flow.at] : undefined);
  const primary =
    flow.at === "confirm"
      ? {
          label: "Make it active",
          onClick: () => void save(true),
          loading: busy === "activate",
          icon: <CircleCheck />,
        }
      : flow.at === "price" || (flow.at === "long" && otherEnd)
        ? nextAction(next)
        : null;

  const starts: { key: string; title: string; detail: string; terms: Terms & { months: number } }[] = [
    ...(usual
      ? [
          {
            key: "usual",
            title: priceWords(usual.priceKobo, usual.pricing),
            detail: `Like ${unbroken(usual.number)}: ${oftenWords(usual.deliveryEvery)}, ${usual.months} months · Usually this`,
            terms: usual,
          },
        ]
      : []),
    ...templates.map((t) => ({
      key: t.id,
      title: priceWords(t.priceKobo, t.pricing),
      detail: `${t.name}: ${oftenWords(t.deliveryEvery)}, ${t.months} months`,
      terms: t,
    })),
  ];

  return (
    <FlowSheet
      title="Write a contract"
      help={<HelpLink screen="sheet:contract" />}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={order.length}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} busy={!!busy} problem={problem} primary={primary} />}
    >
      {flow.at === "who" && (
        <Question title="Who is the contract with?">
          <PickStep
            label="Search customers"
            value={v.customerId || null}
            options={customers.map((c) => ({ id: c.id, title: c.name }))}
            onPick={(id) => {
              const c = customers.find((x) => x.id === id);
              setV((d) => ({ ...d, customerId: id, termsDays: c?.termsDays ?? d.termsDays }));
              go("price");
            }}
            add={{
              kind: "customer",
              onAdded: (c) => {
                keepAdded({ id: c.id, name: c.name, termsDays: c.termsDays, queued: c.queued });
                setV((d) => ({ ...d, customerId: c.id, termsDays: c.termsDays }));
                go("price");
              },
            }}
          />
        </Question>
      )}

      {flow.at === "price" && (
        <Question title="What price did you agree?" hint="Their orders are priced by it while it runs.">
          <div className="space-y-5">
            {starts.length > 0 && (
              <Stagger className="grid gap-3" from={1}>
                {starts.map((s) => (
                  <Choice
                    key={s.key}
                    // One chosen, though a template may hold the same terms as the last contract.
                    selected={picked === s.key && same(s.terms)}
                    onSelect={() => startFrom(s.key, s.terms)}
                    title={s.title}
                    detail={s.detail}
                  />
                ))}
              </Stagger>
            )}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-base font-semibold text-fg">{starts.length ? "Or another price" : "Priced"}</span>
                <PricingSwitch value={v.pricing} onChange={(p) => set("pricing", p)} />
              </div>
              <AmountStep
                id="priceKobo"
                label={v.pricing === "perKg" ? "Price a kg" : "Price a bird"}
                value={price}
                onChange={(k) => set("priceKobo", k ?? Number.NaN)}
                invalid={tried && !!blocker.price}
              />
            </div>
          </div>
        </Question>
      )}

      {flow.at === "often" && (
        <Question title="How often do they take birds?">
          <ChoiceStep<DeliveryEvery>
            value={v.deliveryEvery}
            usual={usual?.deliveryEvery}
            onChoose={(every) => {
              set("deliveryEvery", every);
              go("long");
            }}
            options={DELIVERY_EVERY.map((d) => ({ value: d, title: DELIVERY_LABELS[d] }))}
          />
        </Question>
      )}

      {flow.at === "long" && (
        <Question
          title="For how long?"
          hint={`From ${v.startDate === today ? "today" : dayWords(v.startDate, today)}.`}
        >
          <div className="space-y-3">
            <Stagger className="grid gap-3" from={1}>
              {LENGTHS.map((m) => (
                <Choice
                  key={m}
                  selected={!otherEnd && months === m}
                  onSelect={() => {
                    setMonths(m);
                    setOtherEnd(false);
                    set("endDate", endAfter(v.startDate, m));
                    go("confirm");
                  }}
                  title={`${m} months`}
                  detail={[`To ${dayWords(endAfter(v.startDate, m), today)}`, usual?.months === m && "Usually this"]
                    .filter(Boolean)
                    .join(" · ")}
                />
              ))}
              <Choice
                selected={otherEnd}
                onSelect={() => {
                  setOtherEnd(true);
                  setMonths(null);
                }}
                title="Until another day"
                icon={<CalendarDays aria-hidden />}
              />
            </Stagger>
            {otherEnd && (
              <label className="block space-y-2">
                <span className="block text-base font-semibold text-fg">The last day it applies</span>
                <Input
                  type="date"
                  value={v.endDate}
                  min={v.startDate}
                  aria-invalid={(tried && !!blocker.long) || undefined}
                  onChange={(e) => e.target.value && set("endDate", e.target.value)}
                  className="h-14 text-lg sm:text-lg"
                />
              </label>
            )}
          </div>
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this what you agreed?">
          <div className="space-y-4">
            <ConfirmSentence>{sentence}</ConfirmSentence>
            <MoreDetail open={more} onOpenChange={setMore}>
              <Field id="startDate" label="It starts" error={tried ? errors.startDate : undefined}>
                {(a11y) => (
                  <Input
                    {...a11y}
                    type="date"
                    value={v.startDate}
                    onChange={(e) => {
                      const start = e.target.value;
                      if (!start) return;
                      setFailure(null);
                      // The same length from the new start; an end day of their own stays.
                      setV((d) => ({ ...d, startDate: start, endDate: months ? endAfter(start, months) : d.endDate }));
                    }}
                  />
                )}
              </Field>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
                <Field id="minBirds" label="The fewest birds they take" error={tried ? errors.minBirds : undefined}>
                  {(a11y) => (
                    <Input
                      {...a11y}
                      inputMode="numeric"
                      className="num"
                      placeholder="No minimum"
                      value={v.minBirds ?? ""}
                      onChange={(e) => {
                        const n = e.target.value.replace(/\D/g, "").slice(0, 7);
                        set("minBirds", n ? Number(n) : null);
                      }}
                    />
                  )}
                </Field>
                <Segmented
                  label="Each"
                  value={v.minPer}
                  onChange={(p: MinPer) => set("minPer", p)}
                  options={[
                    { value: "week", label: "a week" },
                    { value: "month", label: "a month" },
                  ]}
                />
              </div>
              <TermsDays
                id="termsDays"
                label="Days to pay each invoice"
                value={v.termsDays}
                onChange={(d) => set("termsDays", d)}
                error={tried ? errors.termsDays : undefined}
              />
              <Field id="reviewOn" label="Prices can be reviewed on" error={tried ? errors.reviewOn : undefined}>
                {(a11y) => (
                  <Input
                    {...a11y}
                    type="date"
                    value={v.reviewOn ?? ""}
                    min={v.startDate}
                    onChange={(e) => set("reviewOn", e.target.value || null)}
                  />
                )}
              </Field>
              <FileDrop
                files={files}
                onChange={setFiles}
                multiple={false}
                label="Attach the signed copy"
                hint="A PDF or photo, up to 5 MB."
                maxSizeMB={5}
              />
              <Field id="notes" label="Notes" error={tried ? errors.notes : undefined} hint="Anything else agreed">
                {(a11y) => (
                  <Textarea
                    {...a11y}
                    rows={2}
                    maxLength={1000}
                    value={v.notes}
                    onChange={(e) => set("notes", e.target.value)}
                  />
                )}
              </Field>
              <div className="space-y-2 rounded-xl border border-dashed border-line-strong p-4">
                <label className="flex items-center justify-between gap-3 text-sm font-semibold text-fg">
                  Keep these terms as a template
                  <ToggleSwitch
                    ariaLabel="Keep these terms as a template"
                    checked={template.on}
                    onChange={(on) => setTemplate((t) => ({ ...t, on }))}
                  />
                </label>
                {template.on && (
                  <Input
                    aria-label="Template name"
                    aria-invalid={(tried && !!templateError) || undefined}
                    placeholder="Lounges, weekly, per kg"
                    maxLength={80}
                    value={template.name}
                    onChange={(e) => setTemplate((t) => ({ ...t, name: e.target.value }))}
                  />
                )}
              </div>
            </MoreDetail>
            <Button
              changes
              variant="ghost"
              fullWidth
              loading={busy === "draft"}
              disabled={!!busy}
              className="text-fg-muted"
              onClick={() => void save(false)}
            >
              Not signed yet? Save it as a draft
            </Button>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
