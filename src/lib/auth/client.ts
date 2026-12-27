/** Calls the app's API from the browser. Errors come back as { status, code, message, field? }. */
import { actingFarm } from "@/lib/farms/acting";
import { FARM_HEADER } from "@/lib/farms/view";
import { ACCOUNT_HEADER, BUSINESS_HEADER, REQUEST_HEADER } from "@/lib/offline/owner";
import { announceReadOnly } from "@/lib/read-only-event";

export type AuthError = { status: number; code: string; message: string; field?: string; details?: unknown };

/** How long a read may take before we say so; changes are left to finish, so nothing is sent twice. */
export const READ_TIMEOUT_MS = 30_000;

/** What to tell someone when the server didn't say: plain words for each kind of trouble. */
export function fallbackMessage(status: number): string {
  if (status === 401) return "You've been signed out. Sign in again to carry on.";
  if (status === 403) return "Your role can't do this. Ask an owner.";
  if (status === 404) return "We couldn't find that. It may have been removed: refresh the page.";
  if (status === 409) return "Someone else changed this just now. Refresh the page and try again.";
  if (status === 413) return "That's too big to send. Try a smaller file.";
  if (status === 429) return "That's a lot of tries. Wait a minute, then try again.";
  if (status >= 500) return "Fowlex had a problem. Try again in a moment.";
  return "Something went wrong. Try again in a moment.";
}

/**
 * `farm` names the farm a request is for while every farm is in view; left out, it's the farm of
 * whatever the person last touched (see OnFarm), if anything. `savedBy` is who a save from the
 * phone's outbox was made by, so the server refuses it under anyone else's session. `requestId` names a
 * change or removal sent from the outbox, so the server runs it once however often it arrives.
 */
export async function authRequest<T>(
  path: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  body?: unknown,
  {
    farm = actingFarm(),
    savedBy,
    requestId,
  }: { farm?: string | null; savedBy?: { accountId: string; businessId: string }; requestId?: string } = {},
): Promise<T> {
  let response: Response;
  const headers: Record<string, string> = {
    ...(body ? { "Content-Type": "application/json" } : {}),
    ...(farm ? { [FARM_HEADER]: farm } : {}),
    ...(savedBy ? { [ACCOUNT_HEADER]: savedBy.accountId, [BUSINESS_HEADER]: savedBy.businessId } : {}),
    ...(requestId && method !== "GET" && method !== "POST" ? { [REQUEST_HEADER]: requestId } : {}),
  };
  try {
    response = await fetch(path, {
      method,
      headers: Object.keys(headers).length ? headers : undefined,
      body: body ? JSON.stringify(body) : undefined,
      ...(method === "GET" && { signal: AbortSignal.timeout(READ_TIMEOUT_MS) }),
    });
  } catch (e) {
    if ((e as Error)?.name === "TimeoutError")
      throw { status: 0, code: "timeout", message: "Fowlex is taking too long to answer. Try again." };
    throw { status: 0, code: "network", message: "Can't reach Fowlex. Check your connection and try again." };
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => ({}));
  // A change from a business that only reads: the shell shows the plans again.
  if (response.status === 403 && data?.error?.code === "read_only") announceReadOnly();
  if (!response.ok)
    throw {
      status: response.status,
      code: data?.error?.code ?? "unknown",
      message: data?.error?.message ?? fallbackMessage(response.status),
      field: data?.error?.field,
      details: data?.error?.details,
    } satisfies AuthError;
  return data as T;
}

/** The same call, for any API. */
export const apiRequest = authRequest;

/** Any thrown thing as an AuthError, so a screen always has words to show. */
export function asProblem(e: unknown): AuthError {
  if (e && typeof e === "object" && typeof (e as AuthError).message === "string" && "status" in e)
    return e as AuthError;
  return { status: 0, code: "unknown", message: fallbackMessage(0) };
}
