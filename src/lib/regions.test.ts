import { describe, expect, it } from "vitest";

import {
  COUNTRIES,
  COUNTRY_CODES,
  CURRENCIES,
  DEFAULT_COUNTRY,
  isCountryCode,
  phoneOf,
  phoneText,
  regionOf,
  statesOf,
  TIMEZONES,
} from "./regions";

describe("regions", () => {
  it("starts with Nigeria, in naira, on Lagos time", () => {
    expect(DEFAULT_COUNTRY).toBe("NG");
    expect(regionOf("NG")).toEqual({ countryCode: "NG", currency: "NGN", timezone: "Africa/Lagos", locale: "en-NG" });
    expect(CURRENCIES.NGN.minorUnits).toBe(100);
  });

  it("gives every country a currency Fowlex knows and a real timezone", () => {
    for (const code of COUNTRY_CODES) {
      expect(Object.keys(CURRENCIES)).toContain(COUNTRIES[code].currency);
      expect(Intl.supportedValuesOf("timeZone")).toContain(COUNTRIES[code].timezone);
      expect(TIMEZONES).toContain(COUNTRIES[code].timezone);
    }
  });

  it("knows its own country codes only", () => {
    expect(isCountryCode("NG")).toBe(true);
    expect(isCountryCode("GH")).toBe(false);
    expect(isCountryCode("toString")).toBe(false);
    expect(isCountryCode(null)).toBe(false);
  });
});

describe("phone numbers and states", () => {
  it("reads a Nigerian number however it was typed", () => {
    for (const typed of [
      "0803 123 4567",
      "08031234567",
      "803-123-4567",
      "+234 803 123 4567",
      "2348031234567",
      "(0803) 123 4567",
    ])
      expect(phoneOf(typed)).toBe("+2348031234567");
  });

  it("refuses what isn't a number here", () => {
    for (const typed of ["", "0803 123", "+44 7700 900123", "080312345678", "0803abc4567", "+234 0803 123 4567"])
      expect(phoneOf(typed)).toBeNull();
    expect(phoneOf(8031234567)).toBeNull();
  });

  it("reads a number back in groups", () => {
    expect(phoneText("+2348031234567")).toBe("+234 803 123 4567");
    expect(phoneText("12345")).toBe("12345");
  });

  it("lists Nigeria's 36 states and the FCT", () => {
    expect(statesOf()).toHaveLength(37);
    expect(statesOf("NG")).toContain("Lagos");
  });
});
