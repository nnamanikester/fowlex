"use client";

import * as React from "react";
import {
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
} from "@simplewebauthn/browser";

import { authRequest } from "./client";

/**
 * Passkeys in the browser (@simplewebauthn/browser), for the app and the console: ask the server
 * for options, let the device make or use the passkey, and send its answer back.
 */
export const passkeysWork = () => typeof window !== "undefined" && browserSupportsWebAuthn();

const never = () => () => undefined;
/** Whether this browser can use passkeys: false while rendering on the server. */
export const usePasskeysWork = () => React.useSyncExternalStore(never, passkeysWork, () => false);

/** Whether this device can keep a passkey itself (a fingerprint, a face, the phone's PIN). */
export async function deviceHasPasskeys() {
  if (!passkeysWork()) return false;
  try {
    return await platformAuthenticatorIsAvailable();
  } catch {
    return false;
  }
}

export const autofillWorks = async () => passkeysWork() && (await browserSupportsWebAuthnAutofill().catch(() => false));

/** The person closed the browser's passkey sheet, or it timed out: not an error to show. */
export const cancelled = (error: unknown) =>
  ["NotAllowedError", "AbortError"].includes((error as { name?: string })?.name ?? "") ||
  (error as { code?: string })?.code === "ERROR_CEREMONY_ABORTED";

/** Stops a waiting passkey prompt (the autofill one, when the page moves on). */
export const stopPasskeyPrompt = () => WebAuthnAbortService.cancelCeremony();

/**
 * Signs in (or answers the second step) with a passkey: options from `optionsPath`, the browser's
 * passkey, then `verifyPath` with `{ purpose, response, ...extra }`. `autofill` waits for the
 * person to pick a passkey from the email field's suggestions.
 */
export async function signInWithPasskey<T>(
  { optionsPath, verifyPath }: { optionsPath: string; verifyPath: string },
  purpose: string,
  { autofill = false, extra = {} }: { autofill?: boolean; extra?: Record<string, unknown> } = {},
): Promise<T> {
  const optionsJSON = await authRequest<Parameters<typeof startAuthentication>[0]["optionsJSON"]>(
    optionsPath,
    "POST",
    { purpose },
  );
  const response = await startAuthentication({ optionsJSON, useBrowserAutofill: autofill });
  return authRequest<T>(verifyPath, "POST", { purpose, response, ...extra });
}

/** Makes a passkey on this device: options from `optionsPath`, then `savePath` with the answer. */
export async function makePasskey<T>(
  { optionsPath, savePath }: { optionsPath: string; savePath: string },
  body: Record<string, unknown> = {},
): Promise<T> {
  const optionsJSON = await authRequest<Parameters<typeof startRegistration>[0]["optionsJSON"]>(
    optionsPath,
    "POST",
    body.purpose ? { purpose: body.purpose } : undefined,
  );
  const response = await startRegistration({ optionsJSON });
  return authRequest<T>(savePath, "POST", { ...body, response });
}

/** A name for a new passkey, from the device: "iPhone", "Mac", "Android phone". */
export function deviceLabel(userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent) {
  if (/iPhone/.test(userAgent)) return "iPhone";
  if (/iPad/.test(userAgent)) return "iPad";
  if (/Android/.test(userAgent)) return "Android phone";
  if (/Mac OS X|Macintosh/.test(userAgent)) return "Mac";
  if (/Windows/.test(userAgent)) return "Windows computer";
  return "This device";
}
