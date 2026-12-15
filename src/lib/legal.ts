// Safe for the browser: data only.

/**
 * Fowlex's terms of service and privacy policy: where they're read (the marketing site) and the
 * version in force. Sign-up saves the versions someone agreed to (TermsAcceptance); publishing new
 * terms is a new version here, so who agreed to which stays plain.
 */
export const TERMS_VERSION = "2026-12-15";
export const PRIVACY_VERSION = "2026-12-15";

/** The marketing site, where the terms, the privacy policy and the pricing page live. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://fowlex.com").replace(/\/$/, "");
export const TERMS_URL = `${SITE_URL}/terms`;
export const PRIVACY_URL = `${SITE_URL}/privacy`;
