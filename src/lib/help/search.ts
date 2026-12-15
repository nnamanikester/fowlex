/**
 * Searching the help centre: a small index over the published guides, in memory, built per
 * request (on the server) or once per page (in the browser, as someone types).
 *
 * Why not a Mongo text index: there are dozens of guides, not thousands, so the whole set fits in
 * a few kilobytes, and a text index can't forgive a typo ("vacine") or know that a farmer's "bags"
 * means feed. In memory it's instant on every keystroke, works offline once the page is open, and
 * reads the same in the app, the console's preview and the tests.
 *
 * How it matches, forgivingly: case and accents don't matter; plurals are made singular ("feeds",
 * "batches", "medicines"); farmers' words are widened to the app's ("bags" → feed, "drugs" →
 * medicine and vaccines, "cash" → money); a word may be one letter off (two for long words, and
 * only from four letters up); the word being typed matches as a beginning ("vacc"). Every word of
 * the question must match somewhere, unless none of the guides has them all: then the best partial
 * matches show. A hit in the title counts most, then keywords, the summary, and the body last.
 */

export type Searchable = {
  slug: string;
  title: string;
  summary: string;
  keywords: readonly string[];
  /** The body's words without the Markdown (plainText). */
  text: string;
};

export type Hit<T extends Searchable> = { guide: T; score: number };

/** Farmers' words, and the app's words they mean. Both ways: searching either finds the other. */
export const SYNONYMS: readonly (readonly string[])[] = [
  ["feed", "bag", "sack", "starter", "grower", "finisher", "mash", "pellet"],
  ["vaccine", "vaccination", "drug", "medicine", "medication", "treatment", "jab", "injection"],
  ["money", "cash", "naira", "fund", "funds"],
  ["pay", "payment", "paid", "transfer", "pos"],
  ["withdraw", "withdrawal", "cash out", "bank"],
  ["bird", "chick", "chicken", "broiler", "flock", "doc", "fowl"],
  ["batch", "flock", "cycle"],
  ["death", "dead", "mortality", "die", "died", "cull"],
  ["sell", "sale", "sold", "buyer"],
  ["customer", "buyer", "client"],
  ["invoice", "bill", "receipt"],
  ["salary", "wage", "payroll", "payslip"],
  ["staff", "worker", "employee", "team", "people"],
  ["expense", "spend", "spending", "cost"],
  ["stock", "store", "inventory"],
  ["count", "stocktake", "stock take"],
  ["weight", "weigh", "kg"],
  ["egg", "eggs", "layer", "crate"],
  ["plan", "subscription", "billing"],
  ["phone", "home screen", "install", "app"],
  ["log", "record", "daily"],
];

const WORD_MAP: Map<string, Set<string>> = (() => {
  const map = new Map<string, Set<string>>();
  for (const group of SYNONYMS) {
    const words = group.map((w) => singular(normalise(w)));
    for (const w of words) {
      const set = map.get(w) ?? new Set<string>();
      for (const other of words) set.add(other);
      map.set(w, set);
    }
  }
  return map;
})();

/** Lower case, no accents, letters and digits only. */
export function normalise(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** One word, singular: "feeds" → "feed", "batches" → "batch", "medicines" → "medicine", "flies" → "fly". */
export function singular(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/(?:ch|sh|x|ss|zz)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("ss") || word.endsWith("us") || word.endsWith("is")) return word;
  if (word.endsWith("s")) return word.slice(0, -1);
  return word;
}

export const words = (text: string) => normalise(text).split(" ").filter(Boolean).map(singular);

/** How many edits (a letter in, out, changed or two swapped) turn `a` into `b`, stopping past `max`. */
export function distance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      row.push(d);
      best = Math.min(best, d);
    }
    if (best > max) return max + 1;
    prev2.splice(0, prev2.length, ...prev);
    prev = row;
  }
  return prev[b.length];
}

/** The typos a word may carry: none under four letters, one up to six, two from seven. */
const allowance = (word: string) => (word.length < 4 ? 0 : word.length < 7 ? 1 : 2);

/** How well one word of the question matches one word of a guide: 1 exact, less when forgiven, 0 not at all. */
function closeness(asked: string, word: string, typing: boolean): number {
  if (asked === word) return 1;
  if (typing && asked.length >= 2 && word.startsWith(asked)) return 0.9;
  if (asked.length >= 4 && word.length > asked.length && word.startsWith(asked)) return 0.8;
  const allowed = allowance(asked);
  if (allowed && distance(asked, word, allowed) <= allowed) return 0.7;
  return 0;
}

const FIELDS = [
  ["title", 10],
  ["keywords", 8],
  ["summary", 4],
  ["text", 1],
] as const;

type Indexed<T> = { guide: T; fields: Record<(typeof FIELDS)[number][0], string[]> };

/** The guides ready to search: each field's words, once. */
export function buildIndex<T extends Searchable>(guides: readonly T[]): Indexed<T>[] {
  return guides.map((guide) => ({
    guide,
    fields: {
      title: words(guide.title),
      keywords: guide.keywords.flatMap(words),
      summary: words(guide.summary),
      text: words(guide.text),
    },
  }));
}

/** The question's words, each widened to the words it means. */
function askedWords(query: string) {
  const asked = words(query);
  return asked.map((w, i) => ({
    forms: [w, ...[...(WORD_MAP.get(w) ?? [])].filter((s) => s !== w)],
    // The last word may still be being typed.
    typing: i === asked.length - 1 && !/\s$/.test(query),
  }));
}

/** How well one guide answers one word of the question: its best field's weight times how close. */
function scoreWord<T>(entry: Indexed<T>, forms: string[], typing: boolean) {
  let best = 0;
  for (const [field, weight] of FIELDS) {
    for (const [k, form] of forms.entries()) {
      // A widened word ("bags" → feed) counts a little less than the word itself.
      const widened = k === 0 ? 1 : 0.85;
      for (const word of entry.fields[field]) {
        const c = closeness(form, word, typing && k === 0);
        if (c) best = Math.max(best, weight * c * widened);
      }
    }
  }
  return best;
}

/**
 * The guides that answer `query`, best first (ties keep the guides' own order). An empty question
 * finds nothing: the page shows its lists instead.
 */
export function search<T extends Searchable>(index: readonly Indexed<T>[], query: string, limit = 20): Hit<T>[] {
  const asked = askedWords(query);
  if (!asked.length) return [];
  const scored = index.map((entry, at) => {
    const each = asked.map(({ forms, typing }) => scoreWord(entry, forms, typing));
    return { guide: entry.guide, at, all: each.every((s) => s > 0), score: each.reduce((a, b) => a + b, 0) };
  });
  const complete = scored.filter((s) => s.all);
  const found = complete.length ? complete : scored.filter((s) => s.score > 0);
  return found
    .sort((a, b) => b.score - a.score || a.at - b.at)
    .slice(0, limit)
    .map(({ guide, score }) => ({ guide, score: Math.round(score * 100) / 100 }));
}

/** Builds and searches in one go, for a one-off question (the server's `?q=`). */
export const searchGuides = <T extends Searchable>(guides: readonly T[], query: string, limit?: number) =>
  search(buildIndex(guides), query, limit);
