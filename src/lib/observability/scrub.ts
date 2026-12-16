/**
 * What Fowlex lets an error report carry to Sentry: ids (the business, the person), the route and
 * which app (the business app or the console), and what went wrong in the code. Never a person's
 * name, email or phone, an amount of money, a request's body, cookies or query, or anything else a
 * business keeps. Every event, transaction and breadcrumb passes through here before it leaves
 * (beforeSend, beforeSendTransaction, beforeBreadcrumb). Pure: no Sentry import, so it's tested
 * as a plain function and safe in the browser.
 */

/** The tags an event may keep. */
export const KEPT_TAGS = ["businessId", "userId", "route", "app"] as const;

/** Request headers worth keeping: none of them says who someone is. */
const KEPT_HEADERS = ["user-agent", "host", "content-type", "accept-language"];

/** Contexts Sentry adds about the runtime, never about the business. */
const KEPT_CONTEXTS = ["runtime", "os", "browser", "device", "app", "trace", "cloud_resource", "culture"];

/** Breadcrumb data worth keeping (a fetch's method and status, its route). */
const KEPT_CRUMB_DATA = ["method", "status_code", "url", "from", "to", "category"];

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
/** A phone number: +234 803 123 4567, 08031234567, 0803-123-4567 (never digits inside an id). */
const PHONE = /(?<![\w.])\+?\d[\d\s-]{8,}\d(?![\w.])/g;
/** Money: ₦12,500.00, NGN 500, 4,500 naira, 250000 kobo. */
const CURRENCY = /(₦|NGN|N(?=\d))\s?-?[\d,]+(\.\d+)?|-?\b[\d,]+(\.\d+)?\s?(kobo|naira)\b/gi;
/** A figure with thousands separators (12,500 or 1,250,000.50), or with two decimal places. */
const GROUPED = /(?<![\w.])-?\d{1,3}(,\d{3})+(\.\d+)?(?![\w.])|(?<![\w.])-?\d+\.\d{2}(?![\w.])/g;
/** A bare number of five or more digits (an amount in kobo, an account number); years are four. */
const LONG_NUMBER = /(?<![\w.])-?\d{5,}(?![\w.])/g;
/** `amountKobo: 500000`, `"total":"12000"`, `fee=150`: a money field and its value. */
const MONEY_FIELD =
  /(["']?\w*(?:amount|kobo|naira|price|total|balance|fee|charge|paid|owed|cost|salary|pay)\w*["']?\s*[:=]\s*)["']?-?\d+(?:[.,]\d+)*["']?/gi;
/** `name: "Ada Obi"`, `customerName=Ada`, `"email":"…"`: a field that names someone, and its value. */
const NAME_FIELD =
  /(["']?\w*(?:name|customer|supplier|employee|email|phone|address|accountnumber|accountno|bvn|nin)\w*["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^,;}\n\]]+)/gi;
/** Anything in quotes (not a JSON key): in an error's words, quoted text is nearly always a value someone typed. */
const QUOTED = /"[^"\n]{1,200}"(?!\s*:)|“[^”\n]{1,200}”|(?<![A-Za-z])'[^'\n]{1,200}'(?![A-Za-z])/g;
/** Two or more capitalised words together ("Ada Obi", "Green Acres Farm"): a name, most likely. */
const CAPITALISED = /\b[A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)+\b/g;
/** One capitalised word after "for", "by", "to", "from" or "customer": "for Ada". */
const AFTER_WORD = /\b(for|by|to|from|customer|supplier|named|dear)\s+[A-Z][\w'’-]+/g;

/** A string with every name, email, phone and amount in it taken out. */
export function scrubText(text: string): string {
  return text
    .replace(EMAIL, "[email]")
    .replace(MONEY_FIELD, "$1[amount]")
    .replace(NAME_FIELD, "$1[redacted]")
    .replace(QUOTED, '"[redacted]"')
    .replace(CURRENCY, "[amount]")
    .replace(PHONE, "[phone]")
    .replace(GROUPED, "[amount]")
    .replace(LONG_NUMBER, "[number]")
    .replace(CAPITALISED, "[name]")
    .replace(AFTER_WORD, "$1 [name]");
}

const OBJECT_ID = /^[a-f\d]{24}$/i;
/** A token in a path (a pay link's, an invite's): long and random. */
const TOKEN = /^[A-Za-z0-9_-]{16,}$/;

/**
 * A path with its ids and tokens taken out, so a pay link's secret never reaches Sentry and the same
 * page always reads the same: /pay/abc…xyz → /pay/[token], /batches/65a…f1 → /batches/[id].
 */
export function routeOf(path: string): string {
  const pathname = path.split(/[?#]/)[0] || "/";
  return pathname
    .split("/")
    .map((part) => {
      if (!part || part.startsWith("[")) return part;
      if (OBJECT_ID.test(part)) return "[id]";
      if (/^\d+$/.test(part)) return "[n]";
      if (TOKEN.test(part) && /\d/.test(part)) return "[token]";
      if (part.includes("@") || part.length > 40) return "[redacted]";
      return part;
    })
    .join("/");
}

/** A URL with no query, fragment or ids: its origin and route. */
export function scrubUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${routeOf(parsed.pathname)}`;
  } catch {
    return routeOf(url);
  }
}

/** The console runs on its own host (admin.fowlex.com); everything else is the business app. */
export function appOf(url: string | undefined): "console" | "app" | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.startsWith("admin.") ? "console" : "app";
  } catch {
    return undefined;
  }
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => !!value && typeof value === "object" && !Array.isArray(value);

/** Deeply scrubs every string in a value (for what's kept, e.g. a stack frame's module). */
function scrubDeep(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return scrubText(value);
  if (depth > 6) return undefined;
  if (Array.isArray(value)) return value.map((v) => scrubDeep(v, depth + 1));
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrubDeep(v, depth + 1)]));
  return value;
}

const pick = (value: unknown, keys: readonly string[]) =>
  isObject(value)
    ? Object.fromEntries(Object.entries(value).filter(([k]) => keys.includes(k.toLowerCase())))
    : undefined;

/** The event shape this file reads: Sentry's ErrorEvent and TransactionEvent both fit it. */
export type ScrubbableEvent = {
  message?: string;
  logentry?: { message?: string; params?: unknown[] };
  transaction?: string;
  tags?: Record<string, unknown>;
  user?: Json;
  request?: Json;
  extra?: Json;
  contexts?: Json;
  breadcrumbs?: Breadcrumb[];
  exception?: { values?: Json[] };
  spans?: Json[];
  [key: string]: unknown;
};

export type Breadcrumb = { message?: string; data?: Json; [key: string]: unknown };

function scrubException(value: Json): Json {
  const stacktrace = isObject(value.stacktrace) ? value.stacktrace : undefined;
  return {
    ...value,
    ...(typeof value.value === "string" && { value: scrubText(value.value) }),
    // How it was caught is kept, never the data passed with it.
    ...(isObject(value.mechanism) && { mechanism: { ...value.mechanism, data: undefined } }),
    ...(stacktrace && {
      stacktrace: {
        ...stacktrace,
        // A frame's local variables can hold anything: a customer, an amount. Only the code stays.
        frames: Array.isArray(stacktrace.frames)
          ? stacktrace.frames.map((frame) => (isObject(frame) ? { ...frame, vars: undefined } : frame))
          : stacktrace.frames,
      },
    }),
  };
}

/** A breadcrumb with its words scrubbed and only safe data kept; dropped if nothing safe is left. */
export function scrubBreadcrumb<B extends Breadcrumb>(crumb: B): B | null {
  const data = pick(crumb.data, KEPT_CRUMB_DATA);
  if (data) for (const key of ["url", "from", "to"]) if (typeof data[key] === "string") data[key] = scrubUrl(data[key]);
  return {
    ...crumb,
    ...(typeof crumb.message === "string" && { message: scrubText(crumb.message) }),
    data: data && Object.keys(data).length ? data : undefined,
  };
}

/**
 * The event as it may leave: ids, route, app and what went wrong in the code, nothing more. Works
 * for errors and transactions alike.
 */
export function scrubEvent<E extends ScrubbableEvent>(event: E): E {
  const url = typeof event.request?.url === "string" ? event.request.url : undefined;
  const tags =
    pick(
      event.tags,
      KEPT_TAGS.map((t) => t.toLowerCase()),
    ) ?? {};
  const route =
    typeof tags.route === "string" ? routeOf(tags.route) : url ? routeOf(new URL(url, "http://x").pathname) : undefined;
  const app = tags.app ?? appOf(url);
  const userId = event.user?.id ?? tags.userId;

  const scrubbed: E = {
    ...event,
    ...(typeof event.message === "string" && { message: scrubText(event.message) }),
    ...(event.logentry && {
      logentry: { message: event.logentry.message && scrubText(event.logentry.message) },
    }),
    ...(typeof event.transaction === "string" && { transaction: routeOf(event.transaction) }),
    tags: { ...tags, ...(route && { route }), ...(app && { app }) },
    user: userId !== undefined ? { id: String(userId) } : undefined,
    request: event.request && {
      method: event.request.method,
      ...(url && { url: scrubUrl(url) }),
      headers: pick(event.request.headers, KEPT_HEADERS),
    },
    // Anything set as extra is the caller's, and may be anything: never sent.
    extra: undefined,
    contexts: scrubDeep(pick(event.contexts, KEPT_CONTEXTS)) as Json | undefined,
    breadcrumbs: event.breadcrumbs?.map((b) => scrubBreadcrumb(b)).filter((b): b is Breadcrumb => !!b),
    exception: event.exception && { ...event.exception, values: event.exception.values?.map(scrubException) },
    spans: event.spans?.map((span) => ({
      ...span,
      ...(typeof span.description === "string" && { description: scrubText(span.description) }),
      data: undefined,
    })),
  };
  if (scrubbed.spans === undefined) delete scrubbed.spans;
  if (scrubbed.breadcrumbs === undefined) delete scrubbed.breadcrumbs;
  if (scrubbed.exception === undefined) delete scrubbed.exception;
  if (scrubbed.request === undefined) delete scrubbed.request;
  if (scrubbed.user === undefined) delete scrubbed.user;
  delete scrubbed.extra;
  return scrubbed;
}
