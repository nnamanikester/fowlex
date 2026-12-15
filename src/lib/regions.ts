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

/** Nigeria's 36 states and the FCT, as people write them. */
const NG_STATES = [
  "Abia",
  "Adamawa",
  "Akwa Ibom",
  "Anambra",
  "Bauchi",
  "Bayelsa",
  "Benue",
  "Borno",
  "Cross River",
  "Delta",
  "Ebonyi",
  "Edo",
  "Ekiti",
  "Enugu",
  "FCT (Abuja)",
  "Gombe",
  "Imo",
  "Jigawa",
  "Kaduna",
  "Kano",
  "Katsina",
  "Kebbi",
  "Kogi",
  "Kwara",
  "Lagos",
  "Nasarawa",
  "Niger",
  "Ogun",
  "Ondo",
  "Osun",
  "Oyo",
  "Plateau",
  "Rivers",
  "Sokoto",
  "Taraba",
  "Yobe",
  "Zamfara",
] as const;

/**
 * Each country's money, time and words; its phone numbers (the dial code, and how many digits
 * follow it); and its states, for a farm's address.
 */
export const COUNTRIES = {
  NG: {
    name: "Nigeria",
    currency: "NGN",
    timezone: "Africa/Lagos",
    locale: "en-NG",
    dialCode: "+234",
    phoneDigits: 10,
    states: NG_STATES,
  },
} as const satisfies Record<
  string,
  {
    name: string;
    currency: CurrencyCode;
    timezone: string;
    locale: string;
    dialCode: string;
    phoneDigits: number;
    states: readonly string[];
  }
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

/** The states a farm in `country` can be in, in order. */
export const statesOf = (country: CountryCode = DEFAULT_COUNTRY): readonly string[] => COUNTRIES[country].states;

/**
 * A phone number in its international form ("+2348031234567"), however it was typed: "0803 123
 * 4567", "803-123-4567", "+234 803 123 4567" or "2348031234567". Null when it isn't one.
 */
export function phoneOf(input: unknown, country: CountryCode = DEFAULT_COUNTRY): string | null {
  if (typeof input !== "string") return null;
  const { dialCode, phoneDigits } = COUNTRIES[country];
  const code = dialCode.slice(1);
  let digits = input.replace(/[\s().-]/g, "");
  if (digits.startsWith("+")) {
    if (!digits.startsWith(dialCode)) return null;
    digits = digits.slice(dialCode.length);
  } else if (digits.startsWith(code) && digits.length === code.length + phoneDigits) digits = digits.slice(code.length);
  else if (digits.startsWith("0") && digits.length === phoneDigits + 1) digits = digits.slice(1);
  if (!/^\d+$/.test(digits) || digits.length !== phoneDigits || digits.startsWith("0")) return null;
  return `${dialCode}${digits}`;
}

/** "+2348031234567" → "+234 803 123 4567", to read back. */
export function phoneText(phone: string) {
  const m = /^(\+\d{3})(\d{3})(\d{3})(\d{4})$/.exec(phone);
  return m ? `${m[1]} ${m[2]} ${m[3]} ${m[4]}` : phone;
}
