// Safe for the browser: data only.

/**
 * The countries and currencies Fowlex runs in. A business picks its country (and with it, its
 * currency, timezone and locale) when it signs up; money, fees, limits and banks are looked up from
 * here, never assumed. Nigeria only for now: adding a country is a new entry, not a code change.
 */
export const CURRENCIES = {
  NGN: { name: "Nigerian naira", symbol: "₦", minorUnits: 100 },
} as const;

export type CurrencyCode = keyof typeof CURRENCIES;
export const CURRENCY_CODES = Object.keys(CURRENCIES) as CurrencyCode[];

export const COUNTRIES = {
  NG: { name: "Nigeria", currency: "NGN", timezone: "Africa/Lagos", locale: "en-NG", dialCode: "+234" },
} as const satisfies Record<
  string,
  { name: string; currency: CurrencyCode; timezone: string; locale: string; dialCode: string }
>;

export type CountryCode = keyof typeof COUNTRIES;
export const COUNTRY_CODES = Object.keys(COUNTRIES) as CountryCode[];

/** Where a business is when it doesn't say: Fowlex started in Nigeria. */
export const DEFAULT_COUNTRY: CountryCode = "NG";

/** Every timezone a business in a supported country can be in. */
export const TIMEZONES = [...new Set(Object.values(COUNTRIES).map((c) => c.timezone))];

export const isCountryCode = (code: unknown): code is CountryCode =>
  typeof code === "string" && Object.hasOwn(COUNTRIES, code);

/** A country's currency, timezone and locale: what a new business there starts with. */
export function regionOf(country: CountryCode) {
  const { currency, timezone, locale } = COUNTRIES[country];
  return { countryCode: country, currency, timezone, locale };
}
