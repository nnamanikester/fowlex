/**
 * Every email Fowlex sends, as content for the layout (`layout.ts`): a subject, a preview line, a
 * title, and blocks. Plain words, the one thing to do as a button, the numbers in a summary.
 * Each template's main link is its first: the plain-text version lists it first too.
 */
import type { Block, EmailContent } from "./layout";
import { formatMoney, formatNaira } from "@/lib/money";
import type { Charges } from "@/lib/money/charges";

export type Built = { subject: string } & EmailContent;

const NG = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** "28 November 2026". */
export const longDay = (iso: string) => NG.format(new Date(`${iso}T12:00:00Z`));
const birds = (n: number) => `${n.toLocaleString("en-NG")} bird${n === 1 ? "" : "s"}`;
const first = (name: string) => name.trim().split(/\s+/)[0] || name;

// ——— Sign-in and accounts ———

export function passwordReset(p: { name: string; link: string; minutes: number }): Built {
  return {
    subject: "Reset your Fowlex password",
    preheader: `Choose a new password. The link works for ${p.minutes} minutes.`,
    title: "Reset your password",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      { kind: "text", text: "Someone (hopefully you) asked to reset the password for your Fowlex account." },
      { kind: "button", label: "Choose a new password", href: p.link },
      {
        kind: "note",
        tone: "info",
        text: `The link works once and expires in ${p.minutes} minutes. If you didn't ask, ignore this email: your password stays as it is.`,
      },
    ],
    reason: "You get this because a password reset was asked for on your account.",
  };
}

/** A password changed (from the account page, or a reset link): so a change they didn't make is seen. */
export function passwordChanged(p: { name: string; link: string }): Built {
  return {
    subject: "Your Fowlex password was changed",
    preheader: "If that was you, there's nothing to do.",
    title: "Your password was changed",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: "The password for your Fowlex account was just changed, and every other device was signed out.",
      },
      {
        kind: "note",
        tone: "warning",
        text: "If you didn't change it, reset your password now and write to support@fowlex.com: someone may know your old one.",
      },
      { kind: "button", label: "Reset my password", href: p.link },
    ],
    reason: "You get this because your Fowlex password was changed.",
  };
}

/** The code that moves an account to a new email address, sent to the new address. */
export function emailChangeCode(p: { name: string; code: string; minutes: number }): Built {
  return {
    subject: `${p.code} is your Fowlex code`,
    preheader: `Enter it in Fowlex to use this email. It works for ${p.minutes} minutes.`,
    title: "Confirm your new email",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      { kind: "text", text: "Enter this code in Fowlex, under My account, to sign in with this email from now on." },
      { kind: "code", label: "Your code", value: p.code },
      {
        kind: "note",
        tone: "info",
        text: `It works once, for ${p.minutes} minutes. If you didn't ask for this, ignore this email: nothing changes.`,
      },
    ],
    reason: "You get this because someone asked to move a Fowlex account to this email.",
  };
}

/** Told at the old address: a move to a new email was asked for, or has happened. */
export function emailChangeNotice(p: { name: string; newEmail: string; done: boolean; link: string }): Built {
  return {
    subject: p.done ? "Your Fowlex email was changed" : "Someone asked to change your Fowlex email",
    preheader: p.done ? `You now sign in with ${p.newEmail}.` : `A code was sent to ${p.newEmail}.`,
    title: p.done ? "Your email was changed" : "A change of email was asked for",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: p.done
          ? `Your Fowlex account now uses **${p.newEmail}**. Emails from Fowlex go there from now on.`
          : `Someone signed in to your Fowlex account asked to use **${p.newEmail}** instead of this address. Nothing changes unless the code sent there is entered.`,
      },
      {
        kind: "note",
        tone: "warning",
        text: "If this wasn't you, reset your password now and write to support@fowlex.com.",
      },
      { kind: "button", label: "Reset my password", href: p.link },
    ],
    reason: "You get this because it's about the Fowlex account for this email.",
  };
}

/** A big "Export everything", ready: the link to download it, signed in, for a few days. */
export function exportReady(p: { name: string; link: string; days: number }): Built {
  return {
    subject: "Your Fowlex export is ready",
    preheader: `Download everything your business keeps on Fowlex. The link works for ${p.days} days.`,
    title: "Your export is ready",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: "Everything your business keeps on Fowlex is in one file: a spreadsheet for each kind of record, and the PDFs of your invoices, statements and payslips.",
      },
      { kind: "button", label: "Download my export", href: p.link },
      {
        kind: "note",
        tone: "info",
        text: `The link works for ${p.days} days, signed in to Fowlex as you. After that, export again from Settings.`,
      },
    ],
    reason: "You get this because you asked to export everything from Fowlex.",
  };
}

/** Confirming the email someone signed up with: the code to type, or the button. */
export function confirmEmail(p: { name: string; code: string; link: string; minutes: number }): Built {
  return {
    subject: `${p.code} is your Fowlex code`,
    preheader: `Enter it in Fowlex to confirm your email. It works for ${p.minutes} minutes.`,
    title: "Confirm your email",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: "Welcome to Fowlex. Enter this code where you're signing up to confirm this email is yours.",
      },
      { kind: "code", label: "Your code", value: p.code },
      { kind: "text", text: "Or confirm it with one tap:" },
      { kind: "button", label: "Confirm my email", href: p.link },
      {
        kind: "note",
        tone: "info",
        text: `The code and the button work once, for ${p.minutes} minutes. If you didn't sign up for Fowlex, ignore this email.`,
      },
    ],
    reason: "You get this because this email was used to sign up for Fowlex.",
  };
}

export function teamInvite(p: { inviter: string; farm: string; role: string; link: string; days: number }): Built {
  return {
    subject: `${p.inviter} invited you to ${p.farm}`,
    preheader: `Join ${p.farm} on Fowlex as ${p.role.toLowerCase()}.`,
    title: `Join ${p.farm} on Fowlex`,
    blocks: [
      {
        kind: "text",
        text: `**${p.inviter}** invited you to work with ${p.farm} on Fowlex, as **${p.role.toLowerCase()}**: the farm's batches, stock, sales and money in one place.`,
      },
      { kind: "button", label: "Set your name and password", href: p.link },
      { kind: "note", tone: "info", text: `The link works once and expires in ${p.days} days.` },
    ],
    reason: `You get this because ${p.inviter} invited this address.`,
  };
}

export function portalInvite(p: {
  contact: string;
  customer: string;
  farm: string;
  link: string;
  days: number;
}): Built {
  return {
    subject: `Your account with ${p.farm}`,
    preheader: "See and pay your invoices, orders and statement, any time.",
    title: `Your account with ${p.farm}`,
    greeting: `Hello ${p.contact},`,
    blocks: [
      {
        kind: "text",
        text: `${p.farm} opened an account for **${p.customer}**: see your invoices and pay them online, your orders, contracts and statement, any time.`,
      },
      { kind: "button", label: "Set your password", href: p.link },
      { kind: "note", tone: "info", text: `The link works once and expires in ${p.days} days.` },
    ],
    reason: `You get this because ${p.farm} keeps ${p.customer}'s account.`,
  };
}

// ——— Customers: invoices, payments, statements, orders, contracts ———

export type InvoiceLine = { description: string; amountKobo: number };

export function invoiceSent(p: {
  customer: string;
  farm: string;
  number: string;
  issueDate: string;
  dueDate: string;
  totalKobo: number;
  balanceKobo: number;
  lines: InvoiceLine[];
  payLink: string;
  bank: { name: string; account: string; accountName: string } | null;
}): Built {
  const blocks: Block[] = [
    { kind: "text", text: `Here is invoice **${p.number}** from ${p.farm}. The PDF is attached.` },
    {
      kind: "summary",
      rows: [
        { label: "Invoice", value: p.number },
        { label: "Issued", value: longDay(p.issueDate) },
        { label: "Due", value: longDay(p.dueDate) },
        ...(p.balanceKobo !== p.totalKobo ? [{ label: "Total", value: formatNaira(p.totalKobo) }] : []),
        { label: "To pay", value: formatNaira(p.balanceKobo), strong: true },
      ],
    },
  ];
  if (p.payLink) {
    blocks.push(
      { kind: "button", label: `Pay ${formatNaira(p.balanceKobo)} now`, href: p.payLink },
      { kind: "text", text: "Pay it online, by card, bank app, USSD or transfer, on any phone." },
    );
  }
  if (p.lines.length)
    blocks.push({
      kind: "table",
      head: ["What for", "Amount"],
      rows: p.lines.map((l) => [l.description, formatNaira(l.amountKobo)]),
      foot: ["Total", formatNaira(p.totalKobo)],
    });
  if (p.bank)
    blocks.push({
      kind: "note",
      tone: "info",
      title: p.payLink ? "Or pay by bank transfer" : "Pay by bank transfer",
      text: `${p.bank.accountName}, ${p.bank.name} **${p.bank.account}**, with ${p.number} as the reference.`,
    });
  return {
    subject: `Invoice ${p.number} from ${p.farm}: ${formatNaira(p.balanceKobo)}`,
    preheader: `${formatNaira(p.balanceKobo)} due on ${longDay(p.dueDate)}.`,
    title: `Invoice ${p.number}`,
    greeting: `Hello ${p.customer},`,
    blocks,
    reason: `You get this because ${p.farm} invoiced you.`,
  };
}

export function invoiceOverdue(p: {
  customer: string;
  farm: string;
  number: string;
  dueDate: string;
  daysLate: number;
  balanceKobo: number;
  payLink: string;
  /** The farm's own account, for a farm customers pay directly. */
  bank?: { name: string; account: string; accountName: string } | null;
}): Built {
  return {
    subject: `Reminder: invoice ${p.number} is ${p.daysLate} day${p.daysLate === 1 ? "" : "s"} past due`,
    preheader: `${formatNaira(p.balanceKobo)} was due on ${longDay(p.dueDate)}.`,
    title: "A friendly reminder",
    greeting: `Hello ${p.customer},`,
    blocks: [
      {
        kind: "text",
        text: `Invoice **${p.number}** from ${p.farm} was due on ${longDay(p.dueDate)}, and ${formatNaira(p.balanceKobo)} is still to pay.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Invoice", value: p.number },
          { label: "Was due", value: longDay(p.dueDate) },
          { label: "Days past due", value: String(p.daysLate) },
          { label: "To pay", value: formatNaira(p.balanceKobo), strong: true },
        ],
      },
      ...(p.payLink
        ? [{ kind: "button", label: `Pay ${formatNaira(p.balanceKobo)} now`, href: p.payLink } as const]
        : []),
      ...(p.bank
        ? [
            {
              kind: "note",
              tone: "info",
              title: p.payLink ? "Or pay by bank transfer" : "Pay by bank transfer",
              text: `${p.bank.accountName}, ${p.bank.name} **${p.bank.account}**, with ${p.number} as the reference.`,
            } as const,
          ]
        : []),
      {
        kind: "text",
        text: "If you've paid already, thank you: please ignore this. Reply to us if anything looks wrong.",
      },
    ],
    reason: `You get this because an invoice from ${p.farm} is past its due date.`,
  };
}

export function paymentReceipt(p: {
  customer: string;
  farm: string;
  number: string;
  amountKobo: number;
  method: string;
  date: string;
  reference: string;
  balanceKobo: number;
  link: string;
  /**
   * The split of a payment made through Paystack (chargesFor), listed so the receipt shows what the
   * pay page showed: Paystack's fee paid by the customer on top (with what they paid in all), or
   * carried by the farm, and Fowlex's charge, carried by the farm.
   */
  charges?:
    | (Pick<Charges, "paystackFee" | "fowlexCharge" | "net"> & Partial<Pick<Charges, "feePaidBy" | "total" | "amount">>)
    | null;
}): Built {
  const paidOff = p.balanceKobo <= 0;
  const onTop = p.charges?.feePaidBy === "customer";
  // What the customer paid on top of the bill: Paystack's fee as they were asked it.
  const paidIn = p.charges?.total ?? p.amountKobo;
  const added = p.charges ? Math.max(0, paidIn - (p.charges.amount ?? p.amountKobo)) : 0;
  const carried = (label: string, minor: number) =>
    minor > 0 ? [{ label: `${label}, paid by ${p.farm}`, value: formatNaira(minor) }] : [];
  const split = !p.charges
    ? []
    : onTop
      ? [
          ...(added > 0
            ? [
                { label: "Paystack's fee, paid by you on top", value: formatNaira(added) },
                { label: "You paid in all", value: formatNaira(paidIn) },
              ]
            : []),
          ...carried("Fowlex's charge", p.charges.fowlexCharge),
          { label: `${p.farm} receives`, value: formatNaira(p.charges.net) },
        ]
      : [
          ...carried("Paystack's fee", p.charges.paystackFee),
          ...carried("Fowlex's charge", p.charges.fowlexCharge),
          { label: `${p.farm} receives`, value: formatNaira(p.charges.net) },
        ];
  return {
    subject: `Payment received: ${formatNaira(p.amountKobo)} for ${p.number}`,
    preheader: paidOff
      ? `${p.number} is paid in full. Thank you.`
      : `${formatNaira(p.balanceKobo)} is left on ${p.number}.`,
    title: "Thank you for your payment",
    greeting: `Hello ${p.customer},`,
    blocks: [
      { kind: "text", text: `${p.farm} received your payment. Keep this email as your receipt.` },
      {
        kind: "summary",
        rows: [
          { label: "Paid", value: formatNaira(p.amountKobo), strong: true },
          { label: "For", value: `Invoice ${p.number}` },
          { label: "On", value: longDay(p.date) },
          { label: "By", value: p.method },
          ...(p.reference ? [{ label: "Reference", value: p.reference }] : []),
          ...split,
          { label: "Left to pay", value: paidOff ? "Nothing: paid in full" : formatNaira(p.balanceKobo) },
        ],
      },
      ...(p.link ? [{ kind: "link", label: "See the invoice", href: p.link } as const] : []),
    ],
    reason: `You get this because you paid ${p.farm}.`,
  };
}

export function statement(p: {
  customer: string;
  farm: string;
  from: string;
  to: string;
  openingKobo: number;
  billedKobo: number;
  paidKobo: number;
  closingKobo: number;
}): Built {
  return {
    subject: `Your statement from ${p.farm}: ${formatNaira(p.closingKobo)} owed`,
    preheader: `${longDay(p.from)} to ${longDay(p.to)}. The PDF is attached.`,
    title: "Your statement",
    greeting: `Hello ${p.customer},`,
    blocks: [
      { kind: "text", text: `Your statement from ${longDay(p.from)} to ${longDay(p.to)} is attached.` },
      {
        kind: "summary",
        rows: [
          { label: "Owed at the start", value: formatNaira(p.openingKobo) },
          { label: "Invoiced", value: formatNaira(p.billedKobo) },
          { label: "Paid", value: formatNaira(p.paidKobo) },
          { label: "Owed now", value: formatNaira(p.closingKobo), strong: true },
        ],
      },
    ],
    reason: `You get this because ${p.farm} sent you your statement.`,
  };
}

export function orderConfirmed(p: {
  name: string;
  farm: string;
  number: string;
  birds: number;
  day: string;
  delivery: boolean;
  totalKobo: number;
  /** Priced per bird: the amount is what they pay, not an estimate. */
  exact: boolean;
  phone: string;
  farmPhone: string;
}): Built {
  return {
    subject: `Your order ${p.number} with ${p.farm}`,
    preheader: `${birds(p.birds)} on ${p.day}. We'll call to confirm.`,
    title: "Thank you for your order",
    greeting: `Hello ${p.name},`,
    blocks: [
      {
        kind: "text",
        text: `Thank you. We have your order for ${birds(p.birds)} on ${p.day}, ${p.delivery ? "delivered to you" : "to collect from the farm"}.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Order", value: p.number },
          { label: "Birds", value: p.birds.toLocaleString("en-NG") },
          { label: p.delivery ? "Delivery" : "Collect", value: p.day },
          { label: p.exact ? "It comes to" : "About", value: formatNaira(p.totalKobo), strong: true },
        ],
      },
      ...(p.exact
        ? []
        : [{ kind: "text", text: "The final amount is worked out when the birds are weighed." } as const]),
      {
        kind: "note",
        tone: "info",
        text: `We'll call you on ${p.phone} to confirm${p.farmPhone ? `, or call us on ${p.farmPhone}` : ""}.`,
      },
    ],
    reason: `You get this because you ordered from ${p.farm}.`,
  };
}

export function contractAgreed(p: {
  customer: string;
  farm: string;
  number: string;
  price: string;
  minimum: string | null;
  delivery: string;
  terms: string;
  from: string;
  to: string;
}): Built {
  return {
    subject: `Your contract ${p.number} with ${p.farm} is agreed`,
    preheader: `${p.price}, ${longDay(p.from)} to ${longDay(p.to)}.`,
    title: "Your contract is agreed",
    greeting: `Hello ${p.customer},`,
    blocks: [
      {
        kind: "text",
        text: `Thank you for your business. Here is what we agreed: from ${longDay(p.from)}, your orders use these terms.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Contract", value: p.number },
          { label: "Price", value: p.price, strong: true },
          ...(p.minimum ? [{ label: "At least", value: p.minimum }] : []),
          { label: "Deliveries", value: p.delivery },
          { label: "Pay within", value: p.terms },
          { label: "Runs", value: `${longDay(p.from)} to ${longDay(p.to)}` },
        ],
      },
    ],
    reason: `You get this because ${p.farm} agreed a contract with you.`,
  };
}

// ——— Suppliers ———

export function supplierPaid(p: {
  supplier: string;
  farm: string;
  amountKobo: number;
  forWhat: string;
  number: string;
  account: string;
  date: string;
}): Built {
  return {
    subject: `${p.farm} sent you ${formatNaira(p.amountKobo)}`,
    preheader: `For ${p.forWhat}. It should be in your account now.`,
    title: "Payment sent",
    greeting: `Hello ${p.supplier},`,
    blocks: [
      {
        kind: "text",
        text: `${p.farm} has paid you. It should be in your account now; your bank's alert has the details too.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Amount", value: formatNaira(p.amountKobo), strong: true },
          { label: "For", value: p.forWhat },
          { label: "Our reference", value: p.number },
          { label: "To", value: p.account },
          { label: "On", value: longDay(p.date) },
        ],
      },
    ],
    reason: `You get this as a supplier to ${p.farm}.`,
  };
}

// ——— The team: owners, managers, sales, finance ———

export function approvalNeeded(p: {
  owner: string;
  actor: string;
  number: string;
  description: string;
  amountKobo: number;
  link: string;
}): Built {
  return {
    subject: `${p.actor} spent ${formatNaira(p.amountKobo)}: approve it?`,
    preheader: `${p.number}: ${p.description}. It counts once you approve it.`,
    title: "An expense to approve",
    greeting: `Hi ${first(p.owner)},`,
    blocks: [
      {
        kind: "text",
        text: `${p.actor} recorded an expense above your approval limit. It doesn't count until you approve it.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Expense", value: p.number },
          { label: "For", value: p.description },
          { label: "Recorded by", value: p.actor },
          { label: "Amount", value: formatNaira(p.amountKobo), strong: true },
        ],
      },
      { kind: "button", label: "Approve or reject", href: p.link },
    ],
    reason: "You get this as an owner: you approve spending above the limit.",
  };
}

export function expenseDecided(p: {
  name: string;
  owner: string;
  number: string;
  description: string;
  amountKobo: number;
  approved: boolean;
  note: string;
  link: string;
}): Built {
  return {
    subject: `${p.number} was ${p.approved ? "approved" : "rejected"}`,
    preheader: p.approved
      ? `${formatNaira(p.amountKobo)} for ${p.description} counts now.`
      : `${p.owner} said: ${p.note || "no reason given"}.`,
    title: p.approved ? "Your expense is approved" : "Your expense was rejected",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: p.approved
          ? `${p.owner} approved **${p.number}** (${p.description}, ${formatNaira(p.amountKobo)}). It counts in the books from now.`
          : `${p.owner} rejected **${p.number}** (${p.description}, ${formatNaira(p.amountKobo)}).`,
      },
      ...(!p.approved && p.note ? [{ kind: "note", tone: "warning", title: "Why", text: p.note } as const] : []),
      { kind: "button", label: "Open the expense", href: p.link },
    ],
    reason: "You get this because you recorded this expense.",
  };
}

export function contractChangeAsked(p: { owner: string; actor: string; number: string; link: string }): Built {
  return {
    subject: `${p.actor} asks to change ${p.number}`,
    preheader: "Nothing changes until you approve it.",
    title: "A contract change to approve",
    greeting: `Hi ${first(p.owner)},`,
    blocks: [
      {
        kind: "text",
        text: `${p.actor} asked to change the terms of **${p.number}**. Nothing changes until you approve it.`,
      },
      { kind: "button", label: "Review the change", href: p.link },
    ],
    reason: "You get this as an owner: you approve changes to agreed contracts.",
  };
}

export function contractChangeDecided(p: {
  name: string;
  owner: string;
  number: string;
  approved: boolean;
  note: string;
  link: string;
}): Built {
  return {
    subject: `Your change to ${p.number} was ${p.approved ? "approved" : "turned down"}`,
    preheader: p.approved ? "The contract has its new terms." : p.note || "See the contract for why.",
    title: p.approved ? "Your change is approved" : "Your change was turned down",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: p.approved
          ? `${p.owner} approved your change: the contract has its new terms.`
          : `${p.owner} turned down your change${p.note ? `: ${p.note}` : "."}`,
      },
      { kind: "button", label: `Open ${p.number}`, href: p.link },
    ],
    reason: "You get this because you asked for this change.",
  };
}

export function contractEnding(p: {
  name: string;
  number: string;
  customer: string;
  price: string;
  endDate: string;
  days: number;
  link: string;
}): Built {
  const when = p.days === 0 ? "today" : p.days === 1 ? "tomorrow" : `in ${p.days} days`;
  return {
    subject: `${p.customer}'s contract ends ${when}`,
    preheader: `${p.number} (${p.price}) ends on ${longDay(p.endDate)}. Agree the next one.`,
    title: `${p.customer}'s contract ends ${when}`,
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `${p.number} with ${p.customer} (${p.price}) ends on ${longDay(p.endDate)}. Agree the next one in time, so their orders keep their price.`,
      },
      { kind: "button", label: "Open the contract", href: p.link },
    ],
    reason: "You get this as an owner or in sales: contracts are yours to renew.",
  };
}

export function newOnlineOrder(p: {
  name: string;
  buyer: string;
  customer: string;
  birds: number;
  day: string;
  delivery: boolean;
  phone: string;
  totalKobo: number;
  link: string;
}): Built {
  return {
    subject: `New order: ${p.birds.toLocaleString("en-NG")} birds for ${p.customer}, ${p.day}`,
    preheader: `${p.buyer} ordered on your order page. Call ${p.phone} to confirm.`,
    title: "A new order came in",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `${p.buyer} (${p.customer}) ordered ${birds(p.birds)} on your order page for ${p.day}, ${p.delivery ? "to be delivered" : "collecting from the farm"}. Call them to confirm.`,
      },
      { kind: "button", label: "Open the order", href: p.link },
      {
        kind: "summary",
        rows: [
          { label: "Call", value: p.phone },
          { label: "Birds", value: p.birds.toLocaleString("en-NG") },
          { label: "About", value: formatNaira(p.totalKobo), strong: true },
        ],
      },
    ],
    reason: "You get this as an owner or in sales: online orders come to you.",
  };
}

export function paymentReceivedTeam(p: {
  name: string;
  customer: string;
  number: string;
  amountKobo: number;
  method: string;
  balanceKobo: number;
  link: string;
}): Built {
  return {
    subject: `${p.customer} paid ${formatNaira(p.amountKobo)}`,
    preheader: `On ${p.number}, by ${p.method.toLowerCase()}. ${p.balanceKobo > 0 ? `${formatNaira(p.balanceKobo)} left.` : "Paid in full."}`,
    title: "Money in",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `**${p.customer}** paid ${formatNaira(p.amountKobo)} on ${p.number}, by ${p.method.toLowerCase()}. It's recorded on the invoice.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Paid", value: formatNaira(p.amountKobo), strong: true },
          {
            label: "Left on the invoice",
            value: p.balanceKobo > 0 ? formatNaira(p.balanceKobo) : "Nothing: paid in full",
          },
        ],
      },
      { kind: "button", label: "Open the invoice", href: p.link },
    ],
    reason: "You get this as an owner or in finance: money coming in is yours to know about.",
  };
}

export function payoutFailed(p: {
  name: string;
  payee: string;
  amountKobo: number;
  number: string;
  reason: string;
  returned: boolean;
  link: string;
}): Built {
  return {
    subject: `Payment to ${p.payee} ${p.returned ? "came back" : "failed"}: ${formatNaira(p.amountKobo)}`,
    preheader: `${p.number} is owed again. Check the account and pay it again.`,
    title: p.returned ? "A payment came back" : "A payment didn't go through",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `The ${formatNaira(p.amountKobo)} transfer to **${p.payee}** for ${p.number} ${p.returned ? "was returned by their bank" : "didn't go through"}. The money is back in the Paystack balance, and ${p.number} is owed again.`,
      },
      ...(p.reason ? [{ kind: "note", tone: "danger", title: "What Paystack said", text: p.reason } as const] : []),
      { kind: "button", label: "Check and pay again", href: p.link },
    ],
    reason: "You get this as an owner: you send the farm's payments.",
  };
}

export function balanceFunded(p: { name: string; totalKobo: number; balanceKobo: number; link: string }): Built {
  return {
    subject: `Paystack balance funded: ${formatNaira(p.totalKobo)}`,
    preheader: `It now holds ${formatNaira(p.balanceKobo)}, ready to pay suppliers and staff.`,
    title: "Money landed in Paystack",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `${formatNaira(p.totalKobo)} has landed in the farm's Paystack balance, ready to pay suppliers and staff.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Came in", value: formatNaira(p.totalKobo) },
          { label: "Balance now", value: formatNaira(p.balanceKobo), strong: true },
        ],
      },
      { kind: "button", label: "Open the balance", href: p.link },
    ],
    reason: "You get this as an owner: the Paystack balance is yours to watch.",
  };
}

export function lowStock(p: {
  name: string;
  farm: string;
  items: { name: string; left: string; reorder: string }[];
  link: string;
}): Built {
  return {
    subject:
      p.items.length === 1
        ? `${p.items[0].name} is running low`
        : `${p.items.length} items are running low at ${p.farm}`,
    preheader: p.items.map((i) => `${i.name}: ${i.left} left`).join(", "),
    title: p.items.length === 1 ? `${p.items[0].name} is running low` : "Time to restock",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      { kind: "text", text: "These are at or under their reorder level:" },
      { kind: "list", items: p.items.map((i) => `**${i.name}**: ${i.left} left (reorder below ${i.reorder})`) },
      { kind: "button", label: "Buy more", href: p.link },
    ],
    reason: "You get this as an owner: stock running low is yours to act on.",
  };
}

/** The day before candling, the move to the hatcher, or hatch day. */
export function hatcheryTomorrow(p: {
  name: string;
  farm: string;
  day: string;
  tasks: { what: string; setting: string; eggs: number; incubator: string }[];
  link: string;
}): Built {
  const one = p.tasks.length === 1 ? p.tasks[0] : null;
  return {
    subject: one
      ? `Tomorrow: ${one.what.toLowerCase()} ${one.setting}`
      : `Tomorrow in the hatchery: ${p.tasks.length} jobs`,
    preheader: p.tasks.map((t) => `${t.what} ${t.setting}`).join(", "),
    title: one ? `Tomorrow: ${one.what.toLowerCase()}` : "Tomorrow in the hatchery",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      { kind: "text", text: `On ${longDay(p.day)}, at ${p.farm}:` },
      {
        kind: "list",
        items: p.tasks.map(
          (t) => `**${t.what}**: ${t.setting}, ${t.eggs.toLocaleString("en-NG")} eggs in ${t.incubator}`,
        ),
      },
      { kind: "button", label: "Open the hatchery", href: p.link },
    ],
    reason: "You get this because you keep the farm's daily log.",
  };
}

export function payslip(p: {
  name: string;
  farm: string;
  month: string;
  netKobo: number;
  paidOn: string | null;
  net: string;
}): Built {
  return {
    subject: `Your payslip for ${p.month}`,
    preheader: p.paidOn ? `${p.net} paid on ${longDay(p.paidOn)}.` : `${p.net} for ${p.month}.`,
    title: `Your pay for ${p.month}`,
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: p.paidOn
          ? `Your pay for ${p.month}, ${p.net}, was paid on ${longDay(p.paidOn)}.`
          : `Your pay for ${p.month} is ${p.net}.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Month", value: p.month },
          ...(p.paidOn ? [{ label: "Paid on", value: longDay(p.paidOn) }] : []),
          { label: "Take-home pay", value: p.net, strong: true },
        ],
      },
      { kind: "text", text: "Your payslip is attached. Thank you for your work." },
    ],
    reason: `You get this as part of ${p.farm}'s team.`,
  };
}

export function monthlySummary(p: {
  name: string;
  month: string;
  incomeKobo: number;
  costKobo: number;
  profitKobo: number;
  margin: string;
  owedKobo: number;
  owingKobo: number;
  liveBirds: number;
  link: string;
}): Built {
  return {
    subject: `${p.month}: ${p.profitKobo >= 0 ? "profit" : "loss"} of ${formatNaira(Math.abs(p.profitKobo))}`,
    preheader: `Income ${formatNaira(p.incomeKobo)}, costs ${formatNaira(p.costKobo)}, margin ${p.margin}.`,
    title: `How ${p.month} went`,
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `Here's the farm's month, as invoiced. The full picture, and the forecast for the months ahead, are in Fowlex.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Income", value: formatNaira(p.incomeKobo) },
          { label: "Costs", value: formatNaira(p.costKobo) },
          { label: p.profitKobo >= 0 ? "Profit" : "Loss", value: formatNaira(p.profitKobo), strong: true },
          { label: "Margin", value: p.margin },
        ],
      },
      {
        kind: "summary",
        rows: [
          { label: "Customers owe", value: formatNaira(p.owedKobo) },
          { label: "We owe suppliers", value: formatNaira(p.owingKobo) },
          { label: "Birds on the farm", value: p.liveBirds.toLocaleString("en-NG") },
        ],
      },
      { kind: "button", label: "Open the month in Fowlex", href: p.link },
    ],
    reason: "You get this as an owner, on the first of each month.",
  };
}

/** "+12" or "−3" against the week before; "same as" when equal. */
const against = (now: number, before: number, unit = "") =>
  now === before
    ? "same as the week before"
    : `${now > before ? "up" : "down"} ${Math.abs(now - before).toLocaleString("en-NG")}${unit} on the week before`;

export function weeklySummary(p: {
  name: string;
  origin: string;
  week: { from: string; to: string };
  houses: { house: string; logged: number; days: number }[];
  birds: number;
  deaths: { week: number; before: number };
  feedKg: { week: number; before: number };
  sales: { kobo: number; birds: number; beforeKobo: number };
  moneyIn: number;
  moneyOut: number;
  owed: { kobo: number; overdue: number; overdueKobo: number };
  coming: string[];
}): Built {
  const logged = p.houses.reduce((n, h) => n + h.logged, 0);
  const days = p.houses.reduce((n, h) => n + h.days, 0);
  const short = p.houses.filter((h) => h.logged < h.days);
  const range = `${longDay(p.week.from)} to ${longDay(p.week.to)}`;
  const blocks: Block[] = [{ kind: "text", text: `Here's the farm's week, ${range}.` }];
  if (p.houses.length) {
    blocks.push({
      kind: "table",
      head: ["House", "Days logged"],
      rows: p.houses.map((h) => [h.house, `${h.logged} of ${h.days}`]),
    });
    if (short.length)
      blocks.push({
        kind: "note",
        tone: "warning",
        text: `${short.map((h) => `${h.house} was logged ${h.logged} of ${h.days} days`).join("; ")}. A day not logged is deaths and feed nobody can see later. It takes a minute a house.`,
      });
    blocks.push({ kind: "link", label: "Open the daily log", href: `${p.origin}/log` });
    blocks.push({
      kind: "summary",
      rows: [
        { label: "Birds on the farm", value: p.birds.toLocaleString("en-NG"), strong: true },
        {
          label: "Died this week",
          value: `${p.deaths.week.toLocaleString("en-NG")}, ${against(p.deaths.week, p.deaths.before)}`,
        },
        {
          label: "Feed used",
          value: `${p.feedKg.week.toLocaleString("en-NG")} kg, ${against(p.feedKg.week, p.feedKg.before, " kg")}`,
        },
      ],
    });
    blocks.push({ kind: "link", label: "Open the batches", href: `${p.origin}/batches` });
  }
  blocks.push({
    kind: "summary",
    rows: [
      {
        label: "Sold",
        value: `${formatNaira(p.sales.kobo)}${p.sales.birds ? ` (${p.sales.birds.toLocaleString("en-NG")} birds)` : ""}`,
      },
      { label: "Money in", value: formatNaira(p.moneyIn) },
      { label: "Money out", value: formatNaira(p.moneyOut) },
      {
        label: "Customers owe",
        value: `${formatNaira(p.owed.kobo)}${p.owed.overdue ? `, ${formatNaira(p.owed.overdueKobo)} overdue` : ""}`,
        strong: true,
      },
    ],
  });
  blocks.push({
    kind: "link",
    label: "Open sales for the week",
    href: `${p.origin}/sales?period=custom&from=${p.week.from}&to=${p.week.to}`,
  });
  if (p.coming.length) {
    blocks.push({ kind: "text", text: "**Coming up this week**" });
    blocks.push({ kind: "list", items: p.coming });
  }
  blocks.push({ kind: "button", label: "Open today on the farm", href: `${p.origin}/today` });
  return {
    subject: !days
      ? `Your week: sold ${formatNaira(p.sales.kobo)}`
      : logged === days
        ? "Your week: every day logged"
        : short.length === 1
          ? `Your week: ${short[0].house} missed ${short[0].days - short[0].logged} ${short[0].days - short[0].logged === 1 ? "day" : "days"}`
          : `Your week: ${short.length} houses missed days`,
    preheader: `Died ${p.deaths.week.toLocaleString("en-NG")}, sold ${formatNaira(p.sales.kobo)}, customers owe ${formatNaira(p.owed.kobo)}.`,
    title: "Your farm's week",
    greeting: `Hi ${first(p.name)},`,
    blocks,
    reason: "You get this on Mondays. Turn it off in My account, under Notifications.",
  };
}

// ——— Fowlex billing: the business's own subscription ———

export function dealEnding(p: { name: string; deal: string; endDate: string; link: string }): Built {
  return {
    subject: `Your Fowlex deal ends on ${longDay(p.endDate)}`,
    preheader: `${p.deal}, until ${longDay(p.endDate)}. After that, your plan's usual price.`,
    title: "Your deal ends soon",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `The deal agreed with Fowlex (${p.deal}) ends on **${longDay(p.endDate)}**. Renewals after that are at your plan's usual price. Nothing else changes, and everything you recorded stays as it is.`,
      },
      { kind: "button", label: "See your billing", href: p.link },
    ],
    reason: "You get this as an owner: the business's Fowlex subscription is yours.",
  };
}

export function trialEnding(p: { name: string; days: number; endDate: string; hasCard: boolean; link: string }): Built {
  const when = p.days === 1 ? "tomorrow" : `in ${p.days} days`;
  return {
    subject: `Your Fowlex trial ends ${when}`,
    preheader: p.hasCard
      ? `On ${longDay(p.endDate)} your card is charged, and everything carries on.`
      : `On ${longDay(p.endDate)}. Choose a plan to keep everything running.`,
    title: `Your trial ends ${when}`,
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: p.hasCard
          ? `Your free trial ends on **${longDay(p.endDate)}**. Your card on file is charged then for your plan, and everything carries on as it is.`
          : `Your free trial ends on **${longDay(p.endDate)}**. Choose a plan and pay by card or transfer to keep everything running. If not, Fowlex turns read-only: everything you recorded stays, ready for when you pay.`,
      },
      { kind: "button", label: p.hasCard ? "See your billing" : "Choose a plan", href: p.link },
    ],
    reason: "You get this as an owner: the business's Fowlex subscription is yours.",
  };
}

/** Its data has been kept a while, read-only: it's to be deleted on a day, unless the business pays. */
export function dataDeletionScheduled(p: { name: string; business: string; date: string; link: string }): Built {
  return {
    subject: `${p.business}'s data on Fowlex is to be deleted on ${longDay(p.date)}`,
    preheader: "Pay to keep everything, or export what you need before then.",
    title: "Your data is to be deleted",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `${p.business} has been read-only on Fowlex for a while, so its records are to be deleted on **${longDay(p.date)}**. Pay for a plan before then and everything stays, as you left it. Until then you can still open and export all of it.`,
      },
      { kind: "button", label: "Keep my data", href: p.link },
    ],
    reason: "You get this as an owner: the business's Fowlex subscription is yours.",
  };
}

export function trialEnded(p: { name: string; link: string }): Built {
  return {
    subject: "Your Fowlex trial has ended",
    preheader: "Everything you recorded is kept. Pay to carry on where you left off.",
    title: "Your trial has ended",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: "Your free trial has ended, so Fowlex is read-only for now: you and your team can see everything, and change nothing. Nothing is lost. Pay for a plan, by card or transfer, and everything comes back as you left it.",
      },
      { kind: "button", label: "Choose a plan and pay", href: p.link },
    ],
    reason: "You get this as an owner: the business's Fowlex subscription is yours.",
  };
}

/**
 * A charge for the subscription didn't go through: the first try, or a retry. Says what happens
 * next (the next try, or the day it turns read-only) and gives the way to pay now.
 */
export function paymentFailed(p: {
  name: string;
  amountKobo: number;
  reason: string;
  /** The day of the next try; null when the tries are over. */
  nextTry: string | null;
  /** The day Fowlex turns read-only, once the tries are over. */
  readOnlyOn: string | null;
  link: string;
}): Built {
  const why = p.reason ? ` (${p.reason.replace(/\.$/, "")})` : "";
  const next = p.nextTry
    ? `We'll try your card again on **${longDay(p.nextTry)}**. You can pay now instead, by card or transfer, and nothing changes.`
    : p.readOnlyOn
      ? `That was the last try. Pay by **${longDay(p.readOnlyOn)}**, by card or transfer, to keep everything running. After that Fowlex turns read-only until it's paid: everything you recorded stays.`
      : "That was the last try. Pay by card or transfer to keep everything running.";
  return {
    subject: p.nextTry ? "Your Fowlex payment didn't go through" : "Your Fowlex subscription is overdue",
    preheader: p.nextTry
      ? `We'll try again on ${longDay(p.nextTry)}, or pay now.`
      : `Pay ${formatNaira(p.amountKobo)} to keep everything running.`,
    title: p.nextTry ? "Your payment didn't go through" : "Your subscription is overdue",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `We couldn't take **${formatNaira(p.amountKobo)}** for your Fowlex subscription${why}. ${next}`,
      },
      { kind: "button", label: "Pay now", href: p.link },
    ],
    reason: "You get this as an owner: the business's Fowlex subscription is yours.",
  };
}

/** Fowlex's invoice and receipt for a subscription payment, the PDF attached. */
export function subscriptionReceipt(p: {
  name: string;
  number: string;
  amountKobo: number;
  plan: string;
  period: { from: string; to: string } | null;
  link: string;
}): Built {
  const period = p.period ? `, for ${longDay(p.period.from)} to ${longDay(p.period.to)}` : "";
  return {
    subject: `Your Fowlex receipt ${p.number}`,
    preheader: `${formatNaira(p.amountKobo)} for Fowlex ${p.plan}. The invoice and receipt is attached.`,
    title: "Thank you for your payment",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text:
          p.amountKobo === 0
            ? `Your deal with Fowlex covers Fowlex ${p.plan}${period}, so there was nothing to pay. The invoice ${p.number} is attached for your records.`
            : `We received **${formatNaira(p.amountKobo)}** for Fowlex ${p.plan}${period}. Your invoice and receipt ${p.number} is attached, and on your billing page. It's in your expenses too, under Software subscription.`,
      },
      { kind: "button", label: "See your billing", href: p.link },
    ],
    reason: "You get this as an owner: the business's Fowlex subscription is yours.",
  };
}

/** The grace days ran out: Fowlex is read-only for the business until it pays. */
export function subscriptionReadOnly(p: { name: string; link: string }): Built {
  return {
    subject: "Fowlex is read-only until your subscription is paid",
    preheader: "Everything you recorded is kept. Pay to carry on where you left off.",
    title: "Fowlex is read-only for now",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: "Your subscription wasn't paid, so Fowlex is read-only for now: you and your team can see and export everything, and change nothing. Nothing is lost. Pay by card or transfer, and everything comes back at once, as you left it.",
      },
      { kind: "button", label: "Pay now", href: p.link },
    ],
    reason: "You get this as an owner: the business's Fowlex subscription is yours.",
  };
}

// ——— The wallet: two-step codes, withdrawals and the bank account ———

const CODE_FOR: Record<string, string> = {
  withdraw: "withdraw from the wallet",
  approve: "approve a withdrawal",
  bank: "change the bank account for withdrawals",
  pin: "set your withdrawal PIN",
  settings: "change who may withdraw",
};

/** A two-step code: six digits, for one thing, for a few minutes. */
export function verificationCode(p: { name: string; code: string; purpose: string; minutes: number }): Built {
  const what = CODE_FOR[p.purpose] ?? "confirm what you're doing";
  return {
    subject: `Your Fowlex code: ${p.code}`,
    preheader: `To ${what}. It works for ${p.minutes} minutes.`,
    title: "Your code",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      { kind: "text", text: `Enter this code in Fowlex to ${what}.` },
      { kind: "code", label: "Code", value: p.code },
      {
        kind: "note",
        tone: "warning",
        text: `It works once, for ${p.minutes} minutes. Fowlex never asks for it by phone or chat. If you didn't ask for it, someone may have your password: change it now.`,
      },
    ],
    reason: "You get this because a code was asked for on your account.",
  };
}

/** What a withdrawal is waiting for, in words. */
const NEXT: Record<string, string> = {
  approval: "It waits for another owner to approve it, for 24 hours.",
  review: "Fowlex checks it first, usually within a working day.",
  pending: "It's on its way to the bank.",
};

/** A withdrawal was asked for: every owner hears of it. */
export function withdrawalAsked(p: {
  name: string;
  by: string;
  amount: number;
  currency: string;
  account: string;
  status: string;
  link: string;
}): Built {
  const money = formatMoney(p.amount, p.currency);
  return {
    subject: `Withdrawal of ${money} by ${p.by}`,
    preheader: `To ${p.account}. ${NEXT[p.status] ?? ""}`.trim(),
    title: "Money is leaving the wallet",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      { kind: "text", text: `**${p.by}** asked to withdraw **${money}** from the wallet to ${p.account}.` },
      ...(NEXT[p.status] ? [{ kind: "text", text: NEXT[p.status] } as const] : []),
      { kind: "button", label: "See the wallet", href: p.link },
      {
        kind: "note",
        tone: "warning",
        text: "Not expected? Tell Fowlex at once (reply to this email), and change your password.",
      },
    ],
    reason: "You get this as an owner: every withdrawal is told to every owner.",
  };
}

const OUTCOME: Record<string, { title: string; text: string }> = {
  success: { title: "Withdrawal sent", text: "reached the bank" },
  failed: { title: "Withdrawal didn't go through", text: "didn't go through; the money is back in the wallet" },
  reversed: { title: "Withdrawal came back", text: "was returned by the bank; the money is back in the wallet" },
  rejected: { title: "Withdrawal stopped", text: "was stopped; the money is back in the wallet" },
  expired: {
    title: "Withdrawal not approved in time",
    text: "wasn't approved by another owner within 24 hours; the money is back in the wallet",
  },
  cancelled: { title: "Withdrawal cancelled", text: "was cancelled; the money is back in the wallet" },
};

/** Fowlex added money to the business's wallet, from its own (wallet.fund): every owner hears of it. */
export function walletFunded(p: {
  name: string;
  business: string;
  amount: number;
  currency: string;
  /** Fowlex's word to the owners, when staff gave one (never the audit log's reason). */
  message?: string;
  link: string;
}): Built {
  const money = formatMoney(p.amount, p.currency);
  return {
    subject: `Fowlex added ${money} to your wallet`,
    preheader: `${money} is in ${p.business}'s wallet now, to spend or withdraw.`,
    title: "Money added to your wallet",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `Fowlex has added **${money}** to ${p.business}'s wallet. It's yours, like any other money there: spend it from the wallet, or withdraw it to your bank.`,
      },
      ...(p.message ? [{ kind: "note", tone: "info", title: "From Fowlex", text: p.message } as const] : []),
      { kind: "button", label: "See the wallet", href: p.link },
    ],
    reason: "You get this as an owner: every change to the wallet is told to every owner.",
  };
}

/** Where a withdrawal ended up. */
export function withdrawalOutcome(p: {
  name: string;
  amount: number;
  currency: string;
  account: string;
  status: string;
  reason: string;
  link: string;
}): Built {
  const o = OUTCOME[p.status] ?? OUTCOME.cancelled;
  const money = formatMoney(p.amount, p.currency);
  return {
    subject: `${o.title}: ${money}`,
    preheader: `The withdrawal to ${p.account} ${o.text}.`,
    title: o.title,
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      { kind: "text", text: `The withdrawal of **${money}** to ${p.account} ${o.text}.` },
      ...(p.reason ? [{ kind: "note", tone: "info", title: "Why", text: p.reason } as const] : []),
      { kind: "button", label: "See the wallet", href: p.link },
    ],
    reason: "You get this as an owner: every withdrawal is told to every owner.",
  };
}

/** The bank account for withdrawals was added or changed: every owner hears of it. */
export function withdrawalBankChanged(p: {
  name: string;
  by: string;
  account: string;
  hours: number;
  link: string;
}): Built {
  return {
    subject: "The bank account for withdrawals changed",
    preheader: `${p.by} set it to ${p.account}. Withdrawals wait ${p.hours} hours.`,
    title: "New bank account for withdrawals",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      { kind: "text", text: `**${p.by}** set the business's bank account for withdrawals to **${p.account}**.` },
      {
        kind: "note",
        tone: "warning",
        text: `For safety, nothing can be withdrawn for the next ${p.hours} hours. Not expected? Tell Fowlex at once (reply to this email): staff can freeze withdrawals.`,
      },
      { kind: "button", label: "See the wallet", href: p.link },
    ],
    reason: "You get this as an owner: changes to where money is withdrawn are told to every owner.",
  };
}

// ——— Help and support ———

/** The receipt for a message sent to Fowlex from the app's Help: we have it, and how it's answered. */
export function supportReceived(p: {
  name: string;
  number: string;
  topic: string;
  message: string;
  link: string;
}): Built {
  return {
    subject: `We got your message (${p.number})`,
    preheader: "Someone at Fowlex will answer you by email, usually within a working day.",
    title: "We got your message",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: "Thanks for writing. Someone at Fowlex will read it and answer you by email, usually within a working day.",
      },
      {
        kind: "summary",
        rows: [
          { label: "Reference", value: p.number },
          { label: "About", value: p.topic },
        ],
      },
      { kind: "note", tone: "info", title: "You wrote", text: p.message },
      { kind: "button", label: "See your messages", href: p.link },
    ],
    reason: "You get this because you sent Fowlex a message from the app.",
  };
}

/** Fowlex's staff answered a message: the answer, and where the whole conversation is. */
export function supportReplied(p: { name: string; number: string; by: string; reply: string; link: string }): Built {
  return {
    subject: `Fowlex answered your message (${p.number})`,
    preheader: p.reply.slice(0, 120),
    title: "We answered your message",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      { kind: "text", text: `**${p.by}** from Fowlex answered:` },
      { kind: "note", tone: "info", text: p.reply },
      { kind: "button", label: "See the conversation", href: p.link },
      { kind: "text", text: "Need more help? Send another message from Help in the app." },
    ],
    reason: `You get this because you sent Fowlex a message (${p.number}).`,
  };
}

/** To Fowlex's support inbox: a business asked for help, with everything attached. */
export function supportArrived(p: {
  number: string;
  business: string;
  name: string;
  email: string;
  role: string;
  plan: string;
  page: string;
  topic: string;
  message: string;
  link: string;
}): Built {
  return {
    subject: `${p.number}: ${p.topic} from ${p.business}`,
    preheader: p.message.slice(0, 120),
    title: `A message from ${p.business}`,
    blocks: [
      {
        kind: "summary",
        rows: [
          { label: "From", value: `${p.name} (${p.role})` },
          { label: "Email", value: p.email },
          { label: "Plan", value: p.plan || "None" },
          { label: "Page", value: p.page || "Not known" },
          { label: "About", value: p.topic },
        ],
      },
      { kind: "note", tone: "info", text: p.message },
      { kind: "button", label: "Answer it in the console", href: p.link },
    ],
    reason: "You get this as Fowlex's support inbox.",
  };
}

// ——— fowlex.com ———

/** A walkthrough, a question or a partnership asked for on fowlex.com, to Fowlex's support inbox. */
export function siteEnquiry(p: {
  want: string;
  name: string;
  phone: string;
  email: string;
  farm: string;
  message: string;
  source: string;
}): Built {
  return {
    subject: `${p.want}: ${p.name}`,
    preheader: `${p.name} (${p.phone}) on fowlex.com. Reply the same working day.`,
    title: p.want,
    greeting: "Hello team,",
    blocks: [
      { kind: "text", text: `${p.name} asked on fowlex.com. We promise a reply the same working day.` },
      {
        kind: "summary",
        rows: [
          { label: "Name", value: p.name, strong: true },
          { label: "Phone", value: p.phone },
          ...(p.email ? [{ label: "Email", value: p.email }] : []),
          ...(p.farm ? [{ label: "Farm", value: p.farm }] : []),
          ...(p.source ? [{ label: "Came from", value: p.source }] : []),
        ],
      },
      ...(p.message ? [{ kind: "note" as const, tone: "info" as const, title: "Their message", text: p.message }] : []),
    ],
    reason: "You get this because this is Fowlex's support email (console, Settings).",
  };
}
