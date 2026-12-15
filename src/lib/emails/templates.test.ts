import { describe, expect, it } from "vitest";

import { renderEmail } from "./layout";
import * as t from "./templates";

const BRAND = { name: "Green Acres", logoUrl: null, origin: "https://app.fowlex.com" };
const text = (b: t.Built) => renderEmail(b, BRAND).text;
const LINK = "https://app.fowlex.com/x";

describe("the emails", () => {
  it("sign-in and invites: one button each, and when the link expires", () => {
    const reset = t.passwordReset({ name: "Ada Obi", link: LINK, minutes: 30 });
    expect(reset).toMatchObject({ subject: "Reset your Fowlex password", greeting: "Hello Ada," });
    expect(text(reset)).toContain(`Choose a new password: ${LINK}`);
    expect(text(reset)).toContain("expires in 30 minutes");
    const team = t.teamInvite({ inviter: "Ada", farm: "Green Acres", role: "Manager", link: LINK, days: 7 });
    expect(team.subject).toBe("Ada invited you to Green Acres");
    expect(text(team)).toContain("as manager");
    const portal = t.portalInvite({
      contact: "Tunde",
      customer: "The Grill",
      farm: "Green Acres",
      link: LINK,
      days: 7,
    });
    expect(portal.subject).toBe("Your account with Green Acres");
    expect(text(portal)).toContain(`Set your password: ${LINK}`);
  });

  it("confirming an email: the code first, a button that does the same, and how long both work", () => {
    const confirm = t.confirmEmail({ name: "Ada Obi", code: "042917", link: LINK, minutes: 30 });
    expect(confirm).toMatchObject({ subject: "042917 is your Fowlex code", greeting: "Hello Ada," });
    expect(text(confirm)).toContain("042917");
    expect(text(confirm)).toContain(`Confirm my email: ${LINK}`);
    expect(text(confirm)).toContain("for 30 minutes");
  });

  it("an invoice: what to pay, the button, the lines, and the bank", () => {
    const base = {
      customer: "The Grill",
      farm: "Green Acres",
      number: "INV-1",
      issueDate: "2026-11-28",
      dueDate: "2026-12-12",
      totalKobo: 5_000_000,
      balanceKobo: 3_000_000,
      lines: [
        { description: "50 birds", amountKobo: 5_100_000 },
        { description: "Discount", amountKobo: -100_000 },
      ],
      payLink: "https://app.fowlex.com/pay/abc",
      bank: { name: "GTBank", account: "0123456789", accountName: "Green Acres Ltd" },
    };
    const full = t.invoiceSent(base);
    expect(full).toMatchObject({
      subject: "Invoice INV-1 from Green Acres: ₦30,000.00",
      preheader: "₦30,000.00 due on 12 December 2026.",
    });
    const body = text(full);
    expect(body).toContain("Total: ₦50,000.00\nTo pay: ₦30,000.00");
    expect(body).toContain("Pay ₦30,000.00 now: https://app.fowlex.com/pay/abc");
    expect(body).toContain("50 birds | ₦51,000.00\nDiscount | -₦1,000.00\nTotal | ₦50,000.00");
    expect(body).toContain("Or pay by bank transfer\nGreen Acres Ltd, GTBank 0123456789, with INV-1 as the reference.");
    // Nothing paid yet, no pay link, no bank, no lines.
    const bare = text(t.invoiceSent({ ...base, balanceKobo: 5_000_000, payLink: "", bank: null, lines: [] }));
    expect(bare).not.toContain("Total: ");
    expect(bare).not.toContain("now:");
    expect(bare).not.toContain("bank transfer");
    expect(text(t.invoiceSent({ ...base, payLink: "" }))).toContain("Pay by bank transfer");
  });

  it("a reminder, a receipt and a statement", () => {
    const late = t.invoiceOverdue({
      customer: "The Grill",
      farm: "Green Acres",
      number: "INV-1",
      dueDate: "2026-11-01",
      daysLate: 7,
      balanceKobo: 3_000_000,
      payLink: LINK,
    });
    expect(late.subject).toBe("Reminder: invoice INV-1 is 7 days past due");
    expect(text(late)).toContain(`Pay ₦30,000.00 now: ${LINK}`);
    expect(
      t.invoiceOverdue({
        ...late,
        customer: "x",
        farm: "y",
        number: "INV-1",
        dueDate: "2026-11-01",
        daysLate: 1,
        balanceKobo: 1,
        payLink: "",
      }).subject,
    ).toBe("Reminder: invoice INV-1 is 1 day past due");
    const receipt = {
      customer: "The Grill",
      farm: "Green Acres",
      number: "INV-1",
      amountKobo: 700_000,
      method: "Cash",
      date: "2026-11-28",
      reference: "GTB-1",
      balanceKobo: 0,
      link: LINK,
    };
    const paid = t.paymentReceipt(receipt);
    expect(paid).toMatchObject({
      subject: "Payment received: ₦7,000.00 for INV-1",
      preheader: "INV-1 is paid in full. Thank you.",
    });
    expect(text(paid)).toContain("Reference: GTB-1\nLeft to pay: Nothing: paid in full");
    expect(text(paid)).toContain(`See the invoice: ${LINK}`);
    const part = t.paymentReceipt({ ...receipt, balanceKobo: 100_000, reference: "", link: "" });
    expect(part.preheader).toBe("₦1,000.00 is left on INV-1.");
    expect(text(part)).not.toContain("Reference");
    expect(text(part)).not.toContain("See the invoice");
    const st = t.statement({
      customer: "The Grill",
      farm: "Green Acres",
      from: "2026-11-01",
      to: "2026-11-30",
      openingKobo: 0,
      billedKobo: 5_000_000,
      paidKobo: 2_000_000,
      closingKobo: 3_000_000,
    });
    expect(st.subject).toBe("Your statement from Green Acres: ₦30,000.00 owed");
    expect(text(st)).toContain("Owed now: ₦30,000.00");
  });

  it("orders and contracts", () => {
    const order = {
      name: "Chi",
      farm: "Green Acres",
      number: "ORD-1",
      birds: 1,
      day: "Friday 4 December",
      delivery: true,
      totalKobo: 900_000,
      exact: true,
      phone: "0803 123 4567",
      farmPhone: "0809 999 0000",
    };
    expect(text(t.orderConfirmed(order))).toContain("1 bird on Friday 4 December, delivered to you");
    expect(text(t.orderConfirmed(order))).toContain("Delivery: Friday 4 December\nIt comes to: ₦9,000.00");
    expect(text(t.orderConfirmed(order))).toContain("or call us on 0809 999 0000");
    const rough = text(t.orderConfirmed({ ...order, birds: 20, delivery: false, exact: false, farmPhone: "" }));
    expect(rough).toContain("20 birds on Friday 4 December, to collect from the farm");
    expect(rough).toContain("About: ₦9,000.00");
    expect(rough).toContain("worked out when the birds are weighed");
    expect(rough).not.toContain("call us");
    const team = {
      name: "Ada",
      buyer: "Chi",
      customer: "Chi's Kitchen",
      birds: 20,
      day: "Friday",
      delivery: true,
      phone: "0803",
      totalKobo: 1,
      link: LINK,
    };
    expect(t.newOnlineOrder(team).subject).toBe("New order: 20 birds for Chi's Kitchen, Friday");
    expect(text(t.newOnlineOrder(team))).toContain("to be delivered");
    expect(text(t.newOnlineOrder({ ...team, delivery: false }))).toContain("collecting from the farm");

    const agreed = {
      customer: "The Grill",
      farm: "Green Acres",
      number: "CON-1",
      price: "₦3,200.00 a kg",
      minimum: "100 birds a week",
      delivery: "Weekly",
      terms: "14 days",
      from: "2026-12-01",
      to: "2027-05-31",
    };
    expect(text(t.contractAgreed(agreed))).toContain("Price: ₦3,200.00 a kg\nAt least: 100 birds a week");
    expect(text(t.contractAgreed({ ...agreed, minimum: null }))).not.toContain("At least");
    const ending = {
      name: "Ada",
      number: "CON-1",
      customer: "The Grill",
      price: "₦3,200.00 a kg",
      endDate: "2026-12-01",
      link: LINK,
    };
    expect([0, 1, 5].map((days) => t.contractEnding({ ...ending, days }).subject)).toEqual([
      "The Grill's contract ends today",
      "The Grill's contract ends tomorrow",
      "The Grill's contract ends in 5 days",
    ]);
    expect(t.contractChangeAsked({ owner: "Ada", actor: "Bayo", number: "CON-1", link: LINK }).subject).toBe(
      "Bayo asks to change CON-1",
    );
    const decided = { name: "Bayo", owner: "Ada", number: "CON-1", note: "", link: LINK };
    expect(t.contractChangeDecided({ ...decided, approved: true })).toMatchObject({
      subject: "Your change to CON-1 was approved",
      preheader: "The contract has its new terms.",
    });
    expect(t.contractChangeDecided({ ...decided, approved: false }).preheader).toBe("See the contract for why.");
    expect(text(t.contractChangeDecided({ ...decided, approved: false, note: "We agreed 100" }))).toContain(
      "Ada turned down your change: We agreed 100",
    );
  });

  it("money: approvals, payouts, the balance and the month", () => {
    const ask = t.approvalNeeded({
      owner: "Ada",
      actor: "Bayo",
      number: "EXP-1",
      description: "Feed",
      amountKobo: 20_000_000,
      link: LINK,
    });
    expect(ask.subject).toBe("Bayo spent ₦200,000.00: approve it?");
    expect(text(ask)).toContain(`Approve or reject: ${LINK}`);
    const decided = {
      name: "Bayo",
      owner: "Ada",
      number: "EXP-1",
      description: "Feed",
      amountKobo: 20_000_000,
      note: "",
      link: LINK,
    };
    expect(t.expenseDecided({ ...decided, approved: true }).subject).toBe("EXP-1 was approved");
    expect(t.expenseDecided({ ...decided, approved: false }).preheader).toBe("Ada said: no reason given.");
    expect(text(t.expenseDecided({ ...decided, approved: false, note: "Too dear" }))).toContain("Why\nToo dear");

    const paid = t.supplierPaid({
      supplier: "Feed mill",
      farm: "Green Acres",
      amountKobo: 36_000_000,
      forWhat: "Starter feed",
      number: "EXP-2",
      account: "GTBank ••••6781",
      date: "2026-11-26",
    });
    expect(paid.subject).toBe("Green Acres sent you ₦360,000.00");
    expect(text(paid)).toContain("To: GTBank ••••6781\nOn: 26 November 2026");
    const failed = {
      name: "Ada",
      payee: "Feed mill",
      amountKobo: 1_000,
      number: "EXP-2",
      reason: "Bad account",
      link: LINK,
    };
    expect(t.payoutFailed({ ...failed, returned: false })).toMatchObject({
      subject: "Payment to Feed mill failed: ₦10.00",
      title: "A payment didn't go through",
    });
    expect(t.payoutFailed({ ...failed, returned: true, reason: "" }).subject).toBe(
      "Payment to Feed mill came back: ₦10.00",
    );
    expect(text(t.payoutFailed({ ...failed, returned: false }))).toContain("What Paystack said\nBad account");

    expect(t.balanceFunded({ name: "Ada", totalKobo: 100_000, balanceKobo: 500_000, link: LINK }).subject).toBe(
      "Paystack balance funded: ₦1,000.00",
    );
    const money = {
      name: "Ada",
      customer: "The Grill",
      number: "INV-1",
      amountKobo: 700_000,
      method: "Paystack",
      link: LINK,
    };
    expect(t.paymentReceivedTeam({ ...money, balanceKobo: 0 }).preheader).toBe("On INV-1, by paystack. Paid in full.");
    expect(t.paymentReceivedTeam({ ...money, balanceKobo: 100 }).preheader).toContain("₦1.00 left.");

    const stock = { name: "Ada", farm: "Green Acres", link: LINK };
    const one = t.lowStock({ ...stock, items: [{ name: "Starter feed", left: "9 bags", reorder: "10 bags" }] });
    expect(one.subject).toBe("Starter feed is running low");
    expect(text(one)).toContain("- Starter feed: 9 bags left (reorder below 10 bags)");
    expect(
      t.lowStock({
        ...stock,
        items: [
          { name: "A", left: "1", reorder: "2" },
          { name: "B", left: "1", reorder: "2" },
        ],
      }).subject,
    ).toBe("2 items are running low at Green Acres");

    const slip = {
      name: "Bola Ade",
      farm: "Green Acres",
      month: "November 2026",
      netKobo: 5_400_000,
      net: "₦54,000.00",
    };
    expect(text(t.payslip({ ...slip, paidOn: "2026-11-28" }))).toContain(
      "Your pay for November 2026, ₦54,000.00, was paid on 28 November 2026.",
    );
    expect(text(t.payslip({ ...slip, paidOn: null }))).not.toContain("Paid on");

    const month = {
      name: "Ada",
      month: "October 2026",
      incomeKobo: 100_000_000,
      costKobo: 80_000_000,
      margin: "20%",
      owedKobo: 0,
      owingKobo: 0,
      liveBirds: 1000,
      link: LINK,
    };
    expect(t.monthlySummary({ ...month, profitKobo: 20_000_000 }).subject).toBe("October 2026: profit of ₦200,000.00");
    expect(t.monthlySummary({ ...month, profitKobo: -5_000_000 }).subject).toBe("October 2026: loss of ₦50,000.00");
    expect(text(t.monthlySummary({ ...month, profitKobo: -5_000_000 }))).toContain("Loss: -₦50,000.00");
  });

  it("a failed subscription payment: the next try, the last day, or just the way to pay", () => {
    const base = { name: "Ada Obi", amountKobo: 6_450_000, reason: "Declined.", link: LINK };
    const retry = t.paymentFailed({ ...base, nextTry: "2027-03-16", readOnlyOn: null });
    expect(retry.subject).toBe("Your Fowlex payment didn't go through");
    expect(text(retry)).toContain(
      "₦64,500.00 for your Fowlex subscription (Declined). We'll try your card again on 16 March 2027",
    );
    const last = t.paymentFailed({ ...base, reason: "", nextTry: null, readOnlyOn: "2027-03-27" });
    expect(last.subject).toBe("Your Fowlex subscription is overdue");
    expect(text(last)).toContain("subscription. That was the last try. Pay by 27 March 2027");
    const bare = t.paymentFailed({ ...base, nextTry: null, readOnlyOn: null });
    expect(text(bare)).toContain("That was the last try. Pay by card or transfer to keep everything running.");
    const readOnly = t.subscriptionReadOnly({ name: "Ada Obi", link: LINK });
    expect(text(readOnly)).toContain(`Pay now: ${LINK}`);
  });
});
