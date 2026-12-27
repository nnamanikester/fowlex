"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { AmountStep, CountStep, QuestionSheet, TextStep, YesNo } from "@/components/flow";
import { Field } from "@/components/auth";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Input, Textarea } from "@/components/ui/input";
import { changeOrKeep, savedWords } from "@/lib/offline/change";
import { refreshWhenOnline } from "@/lib/offline/outbox";
import { unbroken } from "@/lib/flows/words";
import { businessNameOf, formatInvoiceNumber, validateSettings } from "@/lib/settings/rules";
import { useAction } from "@/lib/use-action";
import { useToday } from "@/lib/use-today";

import { BankFlow } from "./bank-flow";
import { SettingsAnswers } from "./settings-answers";
import { FIELDS, type Key, type Values } from "./helpers"; /**
 * The business's settings in small groups (docs/flows.md, "Settings and account"): each one an
 * answer, and a tap asks that one question again and saves it. The farm's bank account is a short
 * flow of its own. Owners only.
 */
export function BusinessSettings({ initial }: { initial: Values }) {
  const router = useRouter();
  const year = useToday()?.slice(0, 4);
  const [values, setValues] = React.useState(initial);
  const [asking, setAsking] = React.useState<Key | null>(null);
  const [draft, setDraft] = React.useState(initial);
  const [tried, setTried] = React.useState(false);
  const action = useAction();

  const ask = (key: Key) => {
    action.clear();
    setTried(false);
    setDraft(values);
    setAsking(key);
  };
  const close = () => setAsking(null);
  const set = <K extends keyof Values>(k: K, value: Values[K]) => {
    action.clear();
    setDraft((d) => ({ ...d, [k]: value }));
  };
  const errors = validateSettings(draft);
  const error = asking ? FIELDS[asking].map((f) => errors[f]).find(Boolean) : undefined;

  const save = (next: Values = draft) => {
    setTried(true);
    const wrong = asking ? FIELDS[asking].map((f) => validateSettings(next)[f]).find(Boolean) : undefined;
    if (wrong) return;
    // With no signal it's kept on the phone and shown as changed meanwhile.
    void action.run(() => changeOrKeep<Values>("/api/settings", next, { label: "Business settings" }), {
      success: (sent) => savedWords(sent),
      onSuccess: (sent) => {
        setValues(sent.queued ? next : sent.result);
        setAsking(null);
        refreshWhenOnline(router);
      },
    });
  };

  const name = businessNameOf(values);
  const card = {
    onClose: close,
    busy: action.busy,
    problem: action.failure?.message ?? (tried ? error : undefined),
    save: { label: "Save", onClick: () => save(), loading: action.busy },
  };
  const text = (
    key: "businessName" | "appName" | "phone" | "email",
    props: Partial<React.ComponentProps<typeof TextStep>>,
  ) => (
    <TextStep
      id={key}
      label={props.label ?? key}
      value={draft[key]}
      onChange={(v) => set(key, v)}
      onDone={() => save()}
      invalid={tried && !!errors[key]}
      {...props}
    />
  );

  return (
    <div className="space-y-6">
      <SettingsAnswers values={values} name={name} year={year} ask={ask} />

      {asking === "businessName" && (
        <QuestionSheet
          {...card}
          title="Change the business name"
          question="What's the business's registered name?"
          hint="On invoices, receipts, statements, payslips, contracts and reports."
        >
          {text("businessName", { label: "Business name", maxLength: 120, autoComplete: "organization" })}
        </QuestionSheet>
      )}
      {asking === "appName" && (
        <QuestionSheet
          {...card}
          title="Change the app name"
          question="What does the farm go by?"
          hint={`In the app, on your order link, the customer portal and emails. Leave it empty to use ${name}.`}
        >
          {text("appName", { label: "App name", maxLength: 60, placeholder: name })}
        </QuestionSheet>
      )}
      {asking === "address" && (
        <QuestionSheet {...card} title="Change the address" question="What's the business's address?">
          <label htmlFor="address" className="sr-only">
            Address
          </label>
          <Textarea
            id="address"
            rows={3}
            autoFocus
            autoComplete="street-address"
            value={draft.address}
            onChange={(e) => set("address", e.target.value)}
            className="text-lg sm:text-lg"
          />
        </QuestionSheet>
      )}
      {asking === "phone" && (
        <QuestionSheet {...card} title="Change the phone" question="Which number do customers call?">
          {text("phone", {
            label: "Phone",
            type: "tel",
            inputMode: "tel",
            autoComplete: "tel",
            placeholder: "0803 000 0000",
          })}
        </QuestionSheet>
      )}
      {asking === "email" && (
        <QuestionSheet {...card} title="Change the email" question="Which email do customers write to?">
          {text("email", { label: "Email", type: "email", inputMode: "email", placeholder: "hello@yourfarm.com" })}
        </QuestionSheet>
      )}
      {asking === "numbers" && (
        <QuestionSheet
          {...card}
          title="Change invoice numbers"
          question="How should invoice numbers go?"
          hint={
            <span aria-live="polite">
              The next one:{" "}
              <strong className="text-fg">
                {year && Number.isSafeInteger(draft.nextInvoiceNumber)
                  ? unbroken(formatInvoiceNumber(draft.invoicePrefix || "INV", year, draft.nextInvoiceNumber))
                  : "…"}
              </strong>
            </span>
          }
        >
          <div className="space-y-5">
            <Field id="invoicePrefix" label="It starts with" hint="1 to 6 capital letters or digits, like INV.">
              {(a11y) => (
                <Input
                  {...a11y}
                  value={draft.invoicePrefix}
                  maxLength={6}
                  onChange={(e) => set("invoicePrefix", e.target.value.toUpperCase())}
                  className="h-14 font-mono text-xl uppercase sm:text-xl"
                />
              )}
            </Field>
            <CountStep
              id="nextInvoiceNumber"
              label="The next number"
              unit="number"
              min={1}
              value={draft.nextInvoiceNumber}
              onChange={(n) => set("nextInvoiceNumber", n)}
            />
          </div>
        </QuestionSheet>
      )}
      {asking === "paymentTermsDays" && (
        <QuestionSheet
          {...card}
          title="Change the days to pay"
          question="How many days do customers have to pay an invoice?"
          hint="0 is on delivery. A customer's contract can say otherwise."
        >
          <CountStep
            id="paymentTermsDays"
            label="Days to pay"
            unit="days"
            min={0}
            max={365}
            quick={[0, 7, 14, 30]}
            value={draft.paymentTermsDays}
            onChange={(n) => set("paymentTermsDays", n)}
          />
        </QuestionSheet>
      )}
      {asking === "vat" && (
        <QuestionSheet {...card} title="Change VAT" question="Do you charge VAT on invoices?">
          <div className="space-y-5">
            <YesNo
              value={draft.vatEnabled}
              onAnswer={(yes) => set("vatEnabled", yes)}
              yes="Yes, charge VAT"
              no="No VAT"
            />
            {draft.vatEnabled && (
              <Field id="vatRateBps" label="At what rate? (%)">
                {(a11y) => (
                  <DecimalInput
                    {...a11y}
                    decimals={2}
                    className="num h-14 text-xl sm:text-xl"
                    value={Number.isFinite(draft.vatRateBps) ? draft.vatRateBps / 100 : null}
                    onValueChange={(n) => set("vatRateBps", n === null ? Number.NaN : Math.round(n * 100))}
                  />
                )}
              </Field>
            )}
          </div>
        </QuestionSheet>
      )}
      {asking === "remindOverdue" && (
        <QuestionSheet
          {...card}
          save={null}
          title="Change payment reminders"
          question="Email customers when an invoice is overdue?"
          hint="The day after it's due, then a week, two weeks and a month on."
        >
          <YesNo
            value={draft.remindOverdue}
            yes="Yes, remind them"
            no="No reminders"
            onAnswer={(yes) => {
              set("remindOverdue", yes);
              save({ ...draft, remindOverdue: yes });
            }}
          />
        </QuestionSheet>
      )}
      {asking === "bank" && (
        <BankFlow
          initial={values}
          name={name}
          busy={action.busy}
          problem={action.failure?.message}
          onClose={close}
          onSave={(bank) => save({ ...values, ...bank })}
          onChange={action.clear}
        />
      )}
      {asking === "expenseApprovalLimitKobo" && (
        <QuestionSheet
          {...card}
          title="Change the approval limit"
          question="Above what amount does an expense wait for an owner's approval?"
          hint="Until it's approved it doesn't count."
        >
          <AmountStep
            id="expenseApprovalLimitKobo"
            label="The amount"
            value={draft.expenseApprovalLimitKobo}
            onChange={(k) => set("expenseApprovalLimitKobo", k ?? Number.NaN)}
            invalid={tried && !!errors.expenseApprovalLimitKobo}
          />
        </QuestionSheet>
      )}
      {asking === "defaultPricePerKgKobo" && (
        <QuestionSheet
          {...card}
          title="Change the price per kg"
          question="What price per kg should a sale start with?"
          hint="When the customer has no contract. Leave it empty to set it each time."
        >
          <AmountStep
            id="defaultPricePerKgKobo"
            label="Price per kg"
            value={draft.defaultPricePerKgKobo}
            onChange={(k) => set("defaultPricePerKgKobo", k)}
            invalid={tried && !!errors.defaultPricePerKgKobo}
          />
        </QuestionSheet>
      )}
      {asking === "stockingDensity" && (
        <QuestionSheet
          {...card}
          title="Change the stocking density"
          question="How many birds go in a square metre?"
          hint="10 to 12 suits open-sided houses; less in the hot season."
        >
          <Field id="stockingDensity" label="Birds per m²">
            {(a11y) => (
              <DecimalInput
                {...a11y}
                className="num h-16 text-3xl sm:text-3xl"
                value={Number.isFinite(draft.stockingDensity) ? draft.stockingDensity : null}
                onValueChange={(n) => set("stockingDensity", n ?? Number.NaN)}
              />
            )}
          </Field>
        </QuestionSheet>
      )}
      {asking === "houseRestDays" && (
        <QuestionSheet
          {...card}
          title="Change the rest between batches"
          question="How many days does a house rest between batches?"
          hint="Cleaning, disinfection and downtime. At least 7 is advised."
        >
          <CountStep
            id="houseRestDays"
            label="Days of rest"
            unit="days"
            min={0}
            max={120}
            quick={[7, 14, 21]}
            value={draft.houseRestDays}
            onChange={(n) => set("houseRestDays", n)}
          />
        </QuestionSheet>
      )}
    </div>
  );
}
