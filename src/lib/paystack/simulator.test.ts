import { beforeEach, describe, expect, it } from "vitest";

import { configureSimulator, payCharge, resetSimulator, simulate } from "./simulator";

const call = (method: string, path: string, body: unknown = {}, query: Record<string, string> = {}) =>
  simulate<Record<string, unknown>>(method, path, query, body);

beforeEach(() => resetSimulator({ balance: 10_000_000 }));

describe("paystack simulator, for Fowlex's own billing", () => {
  it("pays a checkout with the test card it can charge again, then charges that card once per reference", () => {
    call("POST", "/transaction/initialize", {
      reference: "bill_1",
      amount: 2_687_500,
      email: "ada@f.com",
      callback_url: "http://localhost:3000/settings/billing",
    });
    expect(call("GET", "/transaction/verify/bill_1").data).toMatchObject({ status: "ongoing" });
    payCharge("bill_1");
    expect(call("GET", "/transaction/verify/bill_1").data).toMatchObject({
      status: "success",
      channel: "card",
      customer: { email: "ada@f.com" },
      authorization: { authorization_code: "AUTH_simulated", reusable: true, last4: "4081" },
    });
    const charge = { authorization_code: "AUTH_simulated", email: "ada@f.com", amount: 2_687_500, reference: "sub_1" };
    expect(call("POST", "/transaction/charge_authorization", charge).data).toMatchObject({
      status: "success",
      amount: 2_687_500,
    });
    expect(call("POST", "/transaction/charge_authorization", charge)).toMatchObject({
      httpStatus: 400,
      message: "Duplicate Transaction Reference",
    });
    expect(call("POST", "/refund", { transaction: "bill_1" })).toMatchObject({ status: true });
  });
});

describe("paystack simulator", () => {
  it("pays a recipient, takes the amount and fee off the balance, and settles at once", () => {
    const { data } = call("POST", "/transferrecipient", { bank_code: "058", account_number: "0123456789" });
    const recipient = String(data!.recipient_code);
    expect(call("POST", "/transfer", { amount: 3_000_000, recipient, reference: "PAY-1" })).toMatchObject({
      status: true,
      data: { status: "pending", fee: 2_500 },
    });
    expect(call("GET", "/transfer/verify/PAY-1").data).toMatchObject({ status: "success" });
    expect(call("GET", "/balance").data).toEqual([{ currency: "NGN", balance: 6_997_500 }]);
    expect(call("POST", "/transfer", { amount: 100, recipient, reference: "PAY-1" })).toMatchObject({
      httpStatus: 400,
      message: "Transfer reference already exists",
    });
  });

  it("fails a transfer to an account ending 0002 and refunds it; refuses too little balance or no recipient", () => {
    const recipient = String(
      call("POST", "/transferrecipient", { bank_code: "058", account_number: "0123450002" }).data!.recipient_code,
    );
    call("POST", "/transfer", { amount: 600_000, recipient, reference: "PAY-2" });
    expect(call("GET", "/transfer/verify/PAY-2").data).toMatchObject({ status: "failed", fee: 2_500 });
    expect(call("GET", "/balance").data).toEqual([{ currency: "NGN", balance: 10_000_000 }]);
    expect(call("POST", "/transfer", { amount: 20_000_000, recipient, reference: "PAY-3" }).message).toMatch(/balance/);
    expect(call("POST", "/transfer", { amount: 100, recipient: "RCP_nobody", reference: "PAY-4" }).message).toMatch(
      /Recipient/,
    );
    expect(call("POST", "/transfer", { amount: 100, recipient, reference: "PAY-5" }).data).toMatchObject({
      fee: 1_000,
    });
    expect(call("POST", "/transfer", { amount: 6_000_000, recipient, reference: "PAY-6" }).data).toMatchObject({
      fee: 5_000,
    });
  });

  it("waits for an OTP when asked, and only takes the right one", () => {
    resetSimulator({ otp: true });
    const recipient = String(
      call("POST", "/transferrecipient", { bank_code: "058", account_number: "0123456789" }).data!.recipient_code,
    );
    const sent = call("POST", "/transfer", { amount: 100_000, recipient, reference: "PAY-7" });
    expect(sent).toMatchObject({ message: "Transfer requires OTP to continue", data: { status: "otp" } });
    const code = String(sent.data!.transfer_code);
    expect(call("POST", "/transfer/finalize_transfer", { transfer_code: code, otp: "000000" }).message).toBe(
      "Invalid OTP",
    );
    expect(call("POST", "/transfer/finalize_transfer", { transfer_code: code, otp: "123456" }).status).toBe(true);
    expect(call("POST", "/transfer/finalize_transfer", { transfer_code: code, otp: "123456" }).status).toBe(false);
    expect(call("GET", "/transfer/verify/PAY-7").data).toMatchObject({ status: "success" });
  });

  it("doesn't know other calls or references", () => {
    expect(call("GET", "/transfer/verify/nope").httpStatus).toBe(404);
    expect(call("DELETE", "/customer").httpStatus).toBe(404);
    expect(call("GET", "/bank/resolve", {}, { bank_code: "058", account_number: "12" }).httpStatus).toBe(422);
  });
});

describe("paystack simulator's ledger", () => {
  it("lands what Paystack keeps of a payment once, takes a refund, and names each record", () => {
    call("POST", "/transaction/initialize", {
      reference: "bill_2",
      amount: 1_000_000,
      email: "ada@f.com",
      callback_url: "http://localhost:3000/x",
    });
    payCharge("bill_2");
    payCharge("bill_2");
    // Paystack's fee passed on at checkout: ₦10,253.81 charged, ₦253.81 kept, ₦10,000 landed.
    expect(call("GET", "/transaction/verify/bill_2").data).toMatchObject({
      amount: 1_025_381,
      requested_amount: 1_000_000,
      fees: 25_381,
    });
    expect(call("GET", "/balance").data).toEqual([{ currency: "NGN", balance: 10_000_000 + 1_000_000 }]);
    call("POST", "/refund", { transaction: "bill_2", amount: 400_000 });
    call("POST", "/refund", { transaction: "nothing" });
    const rows = call("GET", "/balance/ledger", {}, { perPage: "10" }).data as unknown as {
      model_responsible: string;
      model_row: number;
    }[];
    expect(rows.map((r) => r.model_responsible)).toEqual(["Refund", "Transaction"]);
    expect(call("GET", `/transaction/${rows[1].model_row}`).data).toMatchObject({ reference: "bill_2" });
    expect(call("GET", `/refund/${rows[0].model_row}`).data).toMatchObject({ transaction_reference: "bill_2" });
    expect(call("GET", "/transfer/99").httpStatus).toBe(404);
  });

  it("keeps its fee from what's charged when it isn't passed on, and on transfer accounts and saved cards", () => {
    configureSimulator({ passFees: false });
    call("POST", "/transaction/initialize", {
      reference: "bill_3",
      amount: 1_000_000,
      email: "ada@f.com",
      callback_url: "http://localhost:3000/x",
    });
    payCharge("bill_3");
    expect(call("GET", "/transaction/verify/bill_3").data).toMatchObject({
      amount: 1_000_000,
      requested_amount: 1_000_000,
      fees: 25_000,
    });
    configureSimulator({ passFees: true });
    call("POST", "/charge", { reference: "acct_1", amount: 1_000_000, email: "a@f.com", bank_transfer: {} });
    payCharge("acct_1");
    expect(call("GET", "/transaction/verify/acct_1").data).toMatchObject({ amount: 1_000_000, fees: 25_000 });
    call("POST", "/transaction/charge_authorization", { reference: "sub_9", amount: 1_000_000, email: "a@f.com" });
    expect(call("GET", "/transaction/verify/sub_9").data).toMatchObject({ amount: 1_000_000, fees: 25_000 });
  });
});
