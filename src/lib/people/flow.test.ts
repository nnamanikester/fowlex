import { describe, expect, it } from "vitest";

import { ADD_STEPS, ADVANCE_STEPS, addSentence, advanceSentence, backWords, spreadWords, USUAL_JOBS } from "./flow";

describe("adding someone", () => {
  it("asks four questions, then the sentence", () => {
    expect(ADD_STEPS.filter((s) => s !== "confirm")).toHaveLength(4);
  });

  it("says who, what they do, their pay and phone", () => {
    expect(
      addSentence({
        name: " Ade Bello ",
        job: "Farm hand",
        payType: "monthly",
        rateKobo: 6_000_000,
        phone: "0803 123 4567",
      }),
    ).toBe("Add Ade Bello as farm hand, on ₦60,000 a month. Phone 0803 123 4567.");
    expect(addSentence({ name: "Musa", job: "", payType: "daily", rateKobo: 400_000, phone: "" })).toBe(
      "Add Musa on ₦4,000 a day.",
    );
    expect(
      addSentence({ name: "Ngozi", job: "Attendant", payType: "per-batch", rateKobo: 5_000_000, phone: " " }),
    ).toBe("Add Ngozi as attendant, on ₦50,000 a batch.");
  });
});

describe("every usual job, in the sentence", () => {
  it.each(USUAL_JOBS)("reads right as %s", (job) => {
    expect(addSentence({ name: "Musa Ali", job, payType: "monthly", rateKobo: 5_000_000, phone: "" })).toBe(
      `Add Musa Ali as ${job.toLowerCase()}, on ₦50,000 a month.`,
    );
  });
});

describe("an advance", () => {
  it("asks four questions, then the sentence", () => {
    expect(ADVANCE_STEPS.filter((s) => s !== "confirm")).toHaveLength(4);
  });

  it("says how it comes back", () => {
    expect(spreadWords("2026-12", 1)).toBe("December's pay");
    expect(spreadWords("2026-12", 3)).toBe("each month's pay, December to February");
    expect(backWords(2_000_000, 1)).toBe("All at once");
    expect(backWords(2_000_000, 3)).toBe("₦6,667 a month");
  });

  it("says what was given and how it comes back", () => {
    const base = { name: "Ade", amountKobo: 2_000_000, months: 2, firstPeriod: "2026-12", today: "2026-12-07" };
    expect(advanceSentence({ ...base, paidBy: "cash", date: "2026-12-07" })).toBe(
      "Ade got ₦20,000 today, in cash. ₦10,000 comes out of each month's pay, December to January.",
    );
    expect(advanceSentence({ ...base, months: 1, paidBy: "transfer", date: "2026-12-05" })).toBe(
      "Ade got ₦20,000 on 5 Dec, by transfer. All of it comes out of December's pay.",
    );
    expect(advanceSentence({ ...base, paidBy: "paystack", date: "2026-12-07" })).toBe(
      "Send Ade ₦20,000 through Paystack, from the wallet. ₦10,000 comes out of each month's pay, December to January.",
    );
  });
});
