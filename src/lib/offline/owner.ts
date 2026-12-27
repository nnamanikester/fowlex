// Safe for the browser and the server: who a save waiting on the phone belongs to.

/**
 * A save sent from the phone's outbox names the account and business it was made under, so the
 * server can refuse it when the session sending it is someone else's (another tab signed in as
 * someone else, or switched business): it's kept on the phone for the right person, never written
 * into the wrong business.
 */
export const ACCOUNT_HEADER = "x-fowlex-saved-by";
export const BUSINESS_HEADER = "x-fowlex-saved-in";

/** The server's answer to a save made under another account or business. */
export const NOT_THIS_SESSION = "saved_by_someone_else";

export type OutboxOwner = { accountId: string; businessId: string; farmId?: string | null };

/**
 * A change or removal sent from the outbox names its request id here too, so the server answers the
 * same change sent twice as done (src/lib/offline/once.ts), before it reads the body.
 */
export const REQUEST_HEADER = "x-fowlex-request";
