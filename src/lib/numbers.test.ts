import { describe, expect, it } from "vitest";

import { decimalText, parseDecimal } from "./numbers";

describe("decimals as typed on any phone", () => {
  it("takes a comma or a point as the decimal point, and keeps a half-typed number as it is", () => {
    expect(["1,8", "1.8", "87.", "87,", ",5", "12", ""].map((t) => decimalText(t))).toEqual([
      "1.8",
      "1.8",
      "87.",
      "87.",
      ".5",
      "12",
      "",
    ]);
    // Anything else goes, one point stays, and places stop at the limit.
    expect(decimalText("1.2.3")).toBe("1.23");
    expect(decimalText("2 kg")).toBe("2");
    expect(decimalText("1,23456")).toBe("1.234");
    expect(decimalText("1,23456", 1)).toBe("1.2");
  });

  it("reads the number, or none yet", () => {
    expect(["1,8", "87.", ",5", "0", "12,250"].map((t) => parseDecimal(t))).toEqual([1.8, 87, 0.5, 0, 12.25]);
    expect(["", ".", ",", "kg"].map((t) => parseDecimal(t))).toEqual([null, null, null, null]);
  });
});
