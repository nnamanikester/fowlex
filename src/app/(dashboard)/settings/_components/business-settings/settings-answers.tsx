"use client";

import { AnswerRow, Answers } from "@/components/flow";
import { Panel } from "@/components/kit";
import { naira, unbroken } from "@/lib/flows/words";
import { formatInvoiceNumber } from "@/lib/settings/rules";

import { daysWords, type Key, percent, type Values } from "./helpers";

/** What the settings say now, in groups: a tap on one asks it again. */
export function SettingsAnswers({
  values,
  name,
  year,
  ask,
}: {
  values: Values;
  name: string;
  year: string | undefined;
  ask: (key: Key) => void;
}) {
  return (
    <>
      <Answers title="Business" description="Your names, and how customers reach you.">
        <AnswerRow
          label="Business name"
          value={values.businessName}
          hint="On invoices, receipts, statements, payslips, contracts and reports."
          onChange={() => ask("businessName")}
        />
        <AnswerRow
          label="App name"
          value={values.appName}
          empty={`The business name, ${name}`}
          hint="In the app, on your order link, the customer portal and emails."
          onChange={() => ask("appName")}
        />
        <AnswerRow label="Address" value={values.address} onChange={() => ask("address")} />
        <AnswerRow label="Phone" value={values.phone} onChange={() => ask("phone")} />
        <AnswerRow label="Email" value={values.email} onChange={() => ask("email")} />
      </Answers>

      <Answers title="Invoices" description="Numbering, days to pay, VAT and where customers pay.">
        <AnswerRow
          label="Next invoice number"
          value={year ? unbroken(formatInvoiceNumber(values.invoicePrefix, year, values.nextInvoiceNumber)) : "…"}
          onChange={() => ask("numbers")}
        />
        <AnswerRow
          label="Days customers have to pay"
          value={daysWords(values.paymentTermsDays)}
          hint="Unless their contract says otherwise."
          onChange={() => ask("paymentTermsDays")}
        />
        <AnswerRow
          label="VAT"
          value={values.vatEnabled ? `${percent(values.vatRateBps)} on invoices` : "Not charged"}
          onChange={() => ask("vat")}
        />
        <AnswerRow
          label="Payment reminders"
          value={values.remindOverdue ? "On" : "Off"}
          hint={
            values.remindOverdue
              ? "Customers get an email the day after an invoice is due, then a week, two weeks and a month on."
              : "No reminders sent."
          }
          onChange={() => ask("remindOverdue")}
        />
        <AnswerRow
          label="Bank account customers pay into"
          value={
            values.bankName && values.accountNumber
              ? `${values.bankName} · ${values.accountNumber} · ${values.accountName || name}`
              : ""
          }
          onChange={() => ask("bank")}
        />
      </Answers>

      <Answers title="Approvals and pricing">
        <AnswerRow
          label="Expenses need an owner's approval above"
          value={naira(values.expenseApprovalLimitKobo)}
          onChange={() => ask("expenseApprovalLimitKobo")}
        />
        <AnswerRow
          label="Price per kg to start a sale with"
          value={values.defaultPricePerKgKobo === null ? "" : naira(values.defaultPricePerKgKobo)}
          empty="Set each time"
          hint="When the customer has no contract."
          onChange={() => ask("defaultPricePerKgKobo")}
        />
      </Answers>

      <Answers title="Houses and biosecurity" description="Used when adding houses and placing batches.">
        <AnswerRow
          label="Stocking density"
          value={`${values.stockingDensity.toLocaleString("en-NG")} birds per m²`}
          hint="A house's size is suggested from its floor area at this."
          onChange={() => ask("stockingDensity")}
        />
        <AnswerRow
          label="Rest between batches"
          value={daysWords(values.houseRestDays).replace("On delivery", "None")}
          hint="Cleaning and downtime after a batch leaves. Placing sooner asks to be sure."
          onChange={() => ask("houseRestDays")}
        />
      </Answers>

      <Panel title="Costing">
        <p className="text-sm font-semibold text-fg">Shared costs are split by bird-days</p>
        <p className="mt-1 max-w-2xl text-sm text-fg-muted">
          Rent, power, salaried staff and depreciation for a month are shared across the batches on the farm that month,
          in proportion to how many birds each had and for how many days. A batch of 1,000 birds for 30 days carries
          three times the share of 1,000 birds for 10 days.
        </p>
      </Panel>
    </>
  );
}
