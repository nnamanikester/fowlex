import { describe, expect, it } from "vitest";

import {
  adjusted,
  changeOrder,
  changeSentence,
  lineExtras,
  lowerFirst,
  listWords,
  monthOnly,
  netWith,
  payRunOrder,
  payRunSentence,
  sendableLines,
  sentWords,
} from "./flow";

const line = (over: Partial<Parameters<typeof netWith>[0]> = {}) => ({
  name: "Ade",
  grossKobo: 6_000_000,
  bonusKobo: 0,
  deductionKobo: 0,
  deductionNote: "",
  advanceKobo: 0,
  netKobo: 6_000_000,
  excluded: false,
  hasBank: true,
  ...over,
});

describe("the pay run's questions", () => {
  it("promises no total until 'as usual?' is answered", () => {
    expect(payRunOrder({ usual: null, approved: false, sends: true })).toEqual({ order: ["usual"], settled: false });
  });

  it("as usual: the sentence then sending, two steps before the money moves", () => {
    expect(payRunOrder({ usual: true, approved: false, sends: true }).order).toEqual(["usual", "confirm", "send"]);
    expect(payRunOrder({ usual: true, approved: false, sends: false }).order).toEqual(["usual", "confirm"]);
  });

  it("someone different: whose, then the sentence", () => {
    expect(payRunOrder({ usual: false, approved: false, sends: false })).toEqual({
      order: ["usual", "who", "confirm"],
      settled: true,
    });
  });

  it("approved already: only sending is left", () => {
    expect(payRunOrder({ usual: null, approved: true, sends: true })).toEqual({ order: ["send"], settled: true });
  });
});

describe("one person's change", () => {
  it("asks how much only for money", () => {
    expect(changeOrder(null)).toEqual({ order: ["what"], settled: false });
    expect(changeOrder("bonus").order).toEqual(["what", "bonus", "confirm"]);
    expect(changeOrder("deduction").order).toEqual(["what", "deduction", "confirm"]);
    expect(changeOrder("skip").order).toEqual(["what", "confirm"]);
    expect(changeOrder("reset").order).toEqual(["what", "confirm"]);
  });

  it("keeps the rest of the adjustment, and says what's left to pay", () => {
    const ade = line({ deductionKobo: 100_000, deductionNote: "Broken feeder", advanceKobo: 1_000_000 });
    const a = adjusted(ade, "bonus", 500_000, "");
    expect(a).toEqual({ bonusKobo: 500_000, deductionKobo: 100_000, deductionNote: "Broken feeder", excluded: false });
    expect(netWith(ade, a)).toBe(5_400_000);
    expect(changeSentence(ade, "bonus", a, "2026-12")).toBe("Ade gets a ₦5,000 bonus: ₦54,000 to pay for December.");
  });

  it("takes something off with what it's for", () => {
    const a = adjusted(line(), "deduction", 300_000, "  Broken feeder ");
    expect(a.deductionNote).toBe("Broken feeder");
    expect(changeSentence(line(), "deduction", a, "2026-12")).toBe(
      "₦3,000 comes off Ade's pay for broken feeder: ₦57,000 to pay for December.",
    );
  });

  it("leaves someone out, brings them back, or goes back to as worked out", () => {
    const out = adjusted(line(), "skip", 0, "");
    expect(out.excluded).toBe(true);
    expect(netWith(line(), out)).toBe(0);
    expect(changeSentence(line(), "skip", out, "2026-12")).toBe("Ade isn't paid for December.");
    const back = adjusted(line({ excluded: true }), "pay", 0, "");
    expect(changeSentence(line(), "pay", back, "2026-12")).toBe(
      "Ade is paid for December after all: ₦60,000 to pay for December.",
    );
    const reset = adjusted(
      line({ bonusKobo: 5, deductionKobo: 5, deductionNote: "x", excluded: true }),
      "reset",
      0,
      "",
    );
    expect(reset).toEqual({ bonusKobo: 0, deductionKobo: 0, deductionNote: "", excluded: false });
    expect(changeSentence(line(), "reset", reset, "2026-12")).toBe(
      "Ade's pay goes back to as worked out: ₦60,000 to pay for December.",
    );
  });

  it("never takes pay below nothing", () => {
    const a = adjusted(line({ advanceKobo: 5_000_000 }), "deduction", 2_000_000, "Loan");
    expect(netWith(line({ advanceKobo: 5_000_000 }), a)).toBe(0);
  });
});

describe("the pay run's words", () => {
  const lines = [
    line({ name: "Ade", netKobo: 5_000_000, advanceKobo: 1_000_000 }),
    line({ name: "Bola", netKobo: 3_000_000, hasBank: false }),
    line({ name: "Musa", netKobo: 0, excluded: true, advanceKobo: 200_000 }),
    line({ name: "Ngozi", netKobo: 2_000_000 }),
  ];

  it("approves the total to the people paid, with the advances back and who's paid in cash", () => {
    expect(payRunSentence(lines, "2026-12")).toBe(
      "Approve December's pay: ₦100,000 to 3 people. ₦10,000 of advances taken back. Bola is paid in cash: no bank account.",
    );
    expect(payRunSentence([line()], "2026-12")).toBe("Approve December's pay: ₦60,000 to 1 person.");
    expect(payRunSentence([line({ hasBank: false }), line({ name: "Bola", hasBank: false })], "2026-11")).toBe(
      "Approve November's pay: ₦120,000 to 2 people. Ade and Bola are paid in cash: no bank account.",
    );
  });

  it("sends only to those paid with a bank account", () => {
    expect(sendableLines(lines).map((l) => l.name)).toEqual(["Ade", "Ngozi"]);
  });

  it("says a line's extras short", () => {
    expect(
      lineExtras(line({ bonusKobo: 500_000, advanceKobo: 100_000, deductionKobo: 50_000, deductionNote: "Loan" })),
    ).toBe("+ ₦5,000 bonus · − ₦1,000 advance · − ₦500 loan");
    expect(lineExtras(line())).toBe("");
  });

  it("lowers a reason only where it's said mid-sentence, leaving words in capitals alone", () => {
    expect(lowerFirst("Broken feeder")).toBe("broken feeder");
    expect(lowerFirst("NEPA bill")).toBe("NEPA bill");
    expect(lowerFirst("A broken drinker")).toBe("a broken drinker");
    expect(lowerFirst("")).toBe("");
    expect(lineExtras(line({ deductionKobo: 250_000, deductionNote: "Broken feeder" }))).toBe("− ₦2,500 broken feeder");
  });

  it("lists names and what sending said", () => {
    expect(listWords([])).toBe("");
    expect(listWords(["Ade"])).toBe("Ade");
    expect(listWords(["Ade", "Bola", "Musa"])).toBe("Ade, Bola and Musa");
    expect(sentWords([{ status: "sent" }, { status: "sent" }, { status: "otp" }])).toBe(
      "2 payments sent. 1 waiting for the OTP: tap each to enter it.",
    );
    expect(sentWords([{ status: "sent" }])).toBe("1 payment sent.");
    expect(sentWords([{ status: "failed" }])).toBe("Nothing was sent.");
    expect(monthOnly("2027-01")).toBe("January");
  });
});
