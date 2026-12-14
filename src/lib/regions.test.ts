import { describe, expect, it } from "vitest";

import { COUNTRIES, COUNTRY_CODES, CURRENCIES, DEFAULT_COUNTRY, isCountryCode, regionOf, TIMEZONES } from "./regions";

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
