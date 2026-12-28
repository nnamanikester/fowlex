import type { BatchView } from "@/lib/batches/service";
import { type FarmDayBatch, type FarmDayInput, type Photo, SIGN_WORDS, type Sign } from "@/lib/logs/farm-day/rules";
import { counted } from "@/lib/words";

/*
 * The farm's day, worked out from the answers (pure, so it's tested alone): which questions to ask,
 * what to send, and the sentence to check before it's saved.
 */

/** What the log needs to know of a batch. */
export type DayBatch = Pick<
  BatchView,
  "id" | "code" | "houseName" | "liveBirds" | "liveCocks" | "type" | "breeder" | "placedOn"
> & {
  /** Placed on this phone with no signal: the request that adds it, which the day waits behind. */
  queued?: string;
};

/** What was said about a batch that wasn't alright. `photo` is picked on this phone; `saved` was uploaded before. */
export type BatchAnswer = {
  deaths: number;
  culls: number;
  cockDeaths: number;
  signs: Sign[];
  notes: string;
  photo: File | null;
  saved: Photo | null;
};

export type DayAnswers = {
  date: string;
  /** Everything alright on the farm: yes, no, or not answered yet. */
  fine: boolean | null;
  /** The batches ticked as not alright, in the order they show. */
  wrong: string[];
  batches: Record<string, BatchAnswer>;
};

export const NO_ANSWER: BatchAnswer = {
  deaths: 0,
  culls: 0,
  cockDeaths: 0,
  signs: [],
  notes: "",
  photo: null,
  saved: null,
};

export type Step = "day" | "alright" | "which" | `batch:${string}` | "check";

export const answerOf = (a: DayAnswers, id: string) => a.batches[id] ?? NO_ANSWER;

/** The batches ticked, as the farm has them (one with no birds now is left out). */
export const wrongOf = (a: DayAnswers, batches: DayBatch[]) =>
  a.fine === false ? batches.filter((b) => a.wrong.includes(b.id)) : [];

/** The questions, in order, for these answers. With one batch, "Which batches?" isn't asked: it's that one. */
export function stepsOf(a: DayAnswers, batches: DayBatch[], { pickDay = false } = {}): Step[] {
  return [
    ...(pickDay ? (["day"] as const) : []),
    "alright",
    ...(a.fine === false && batches.length > 1 ? (["which"] as const) : []),
    ...wrongOf(a, batches).map((b) => `batch:${b.id}` as const),
    "check",
  ];
}

const said = (x: BatchAnswer) =>
  x.deaths > 0 || x.culls > 0 || x.cockDeaths > 0 || x.signs.length > 0 || !!x.notes.trim() || !!x.photo || !!x.saved;

/** What stops a step going on, in plain words; nothing when it can. */
export function problemOf(step: Step, a: DayAnswers, batches: DayBatch[]): string | undefined {
  if (step === "alright" && a.fine === null) return "Say whether everything is alright first.";
  if (step === "which" && !wrongOf(a, batches).length) return "Tick the batches that aren't alright.";
  if (step.startsWith("batch:")) {
    const batch = batches.find((b) => `batch:${b.id}` === step);
    if (!batch) return undefined;
    const x = answerOf(a, batch.id);
    if (!said(x)) return `Say what's wrong in ${batch.code}: how many died, or what you see.`;
    if (x.deaths + x.culls > batch.liveBirds)
      return `${batch.code} has ${counted(batch.liveBirds, "bird")}: died and culled can't be more.`;
    if (x.cockDeaths > batch.liveCocks) return `${batch.code} has ${counted(batch.liveCocks, "cock")}.`;
    if (x.notes.length > 500) return "Keep the note to 500 characters.";
  }
  return undefined;
}

/** The body to send, and the photos to upload into it first. */
export function bodyOf(a: DayAnswers, batches: DayBatch[]) {
  const wrong = wrongOf(a, batches);
  // The batches with something to say, and those placed on this phone (named, so the day waits for them).
  const named = batches.filter((b) => wrong.includes(b) || b.queued);
  const files: { field: string; file: File }[] = [];
  const list: FarmDayBatch[] = named.map((b, i) => {
    const x = wrong.includes(b) ? answerOf(a, b.id) : NO_ANSWER;
    if (x.photo) files.push({ field: `batches.${i}.photo`, file: x.photo });
    return {
      batchId: b.id,
      deaths: x.deaths,
      culls: x.culls,
      cockDeaths: b.breeder ? x.cockDeaths : 0,
      signs: x.signs,
      notes: x.notes.trim(),
      photo: x.photo ? null : x.saved,
      eggs: null,
      avgWeightGrams: null,
    };
  });
  const body: FarmDayInput = { date: a.date, batches: list };
  // A batch placed on this phone goes first; the day waits behind it in the outbox.
  const after = named.flatMap((b, i) => (b.queued ? [{ requestId: b.queued, field: `batches.${i}.batchId` }] : []));
  return { body, files, after };
}

/** "a, b and c". */
export const listWords = (words: string[]) =>
  words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;

const first = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One batch that wasn't alright, in words: "3 died in B-04, 1 culled; coughing and droopy." */
function batchWords(b: DayBatch, x: BatchAnswer) {
  const seen = listWords(x.signs.map((s) => SIGN_WORDS[s].toLowerCase()));
  const lost = [
    x.deaths ? `${x.deaths.toLocaleString("en-NG")} died` : "",
    x.cockDeaths ? `${counted(x.cockDeaths, "cock")} died` : "",
    x.culls ? `${x.culls.toLocaleString("en-NG")} culled` : "",
  ].filter(Boolean);
  if (lost.length) return `${first(listWords(lost))} in ${b.code}${seen ? `; ${seen}` : ""}.`;
  return seen ? `${b.code}: ${seen}.` : `${b.code} isn't right.`;
}

/** The day in one sentence: "All 10 batches fine." or "9 batches fine. 3 died in B-04." */
export function sentenceOf(a: DayAnswers, batches: DayBatch[]) {
  const wrong = wrongOf(a, batches);
  const fine = batches.length - wrong.length;
  // What went wrong first; then the rest, never counting a batch that wasn't alright as fine.
  const birds = !wrong.length
    ? [batches.length === 1 ? `${batches[0].code} is fine.` : `All ${batches.length} batches fine.`]
    : [
        ...wrong.map((b) => batchWords(b, answerOf(a, b.id))),
        ...(fine ? [fine === 1 ? "The other batch is fine." : `The other ${fine} batches are fine.`] : []),
      ];
  return birds.join(" ");
}

/** The parts of the day, in order, for the progress: never a count of questions that jumps as answers add them. */
export const SECTIONS = ["Birds", "Check"] as const;
export type Section = (typeof SECTIONS)[number];
export const sectionOf = (step: Step): Section => (step === "check" ? "Check" : "Birds");

/** The answers of a day saved (or waiting on this phone), to open it again. */
export function answersFrom(day: Pick<FarmDayInput, "date" | "batches">): DayAnswers {
  const wrong = day.batches.filter((b) =>
    said({ ...NO_ANSWER, ...b, signs: b.signs ?? [], photo: null, saved: b.photo }),
  );
  return {
    date: day.date,
    fine: !wrong.length,
    wrong: wrong.map((b) => b.batchId),
    batches: Object.fromEntries(
      wrong.map((b) => [
        b.batchId,
        {
          deaths: b.deaths ?? 0,
          culls: b.culls ?? 0,
          cockDeaths: b.cockDeaths ?? 0,
          signs: b.signs ?? [],
          notes: b.notes ?? "",
          photo: null,
          saved: b.photo ?? null,
        },
      ]),
    ),
  };
}
