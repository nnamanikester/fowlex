import { describe, expect, it } from "vitest";

import { batchesWords, dueFor } from "./given";
import { answersFrom, bodyOf, type DayAnswers, type DayBatch, listWords, NO_ANSWER, sentenceOf, stepsOf } from "./plan";

const batch = (n: number): DayBatch => ({
  id: `b${n}`,
  code: `B-0${n}`,
  houseName: `House ${n}`,
  liveBirds: 100,
  liveCocks: 0,
  type: "broiler",
  breeder: false,
  placedOn: "2026-11-01",
});
const THREE = [batch(1), batch(2), batch(3)];
const day = (over: Partial<DayAnswers> = {}): DayAnswers => ({
  date: "2026-12-07",
  fine: false,
  wrong: [],
  batches: {},
  medAny: null,
  medicine: [],
  eggs: {},
  storeAny: null,
  finished: [],
  bought: [],
  weights: {},
  ...over,
});

describe("the farm's day, worked out", () => {
  it("asks which batches only with more than one, and each ticked batch in the farm's order", () => {
    expect(stepsOf(day({ fine: null }), THREE)).toEqual(["alright", "medicine", "store", "check"]);
    expect(stepsOf(day({ wrong: ["b3", "b1"] }), THREE)).toEqual([
      "alright",
      "which",
      "batch:b1",
      "batch:b3",
      "medicine",
      "store",
      "check",
    ]);
    expect(stepsOf(day({ fine: true, wrong: ["b1"] }), THREE, { pickDay: true })).toEqual([
      "day",
      "alright",
      "medicine",
      "store",
      "check",
    ]);
  });

  it("says each batch the way people do", () => {
    const said = (x: Partial<typeof NO_ANSWER>) =>
      sentenceOf(day({ wrong: ["b2"], batches: { b2: { ...NO_ANSWER, ...x } } }), THREE);
    expect(said({ culls: 2 })).toBe("2 batches fine. 2 culled in B-02.");
    expect(said({ deaths: 1, culls: 2, signs: ["not_eating", "coughing", "other"] })).toBe(
      "2 batches fine. 1 died and 2 culled in B-02; not eating, coughing and something else.",
    );
    expect(said({ notes: "Wet litter" })).toBe("2 batches fine. B-02 isn't right.");
    expect(sentenceOf(day({ fine: true }), [batch(1)])).toBe("B-01 is fine.");
    expect(sentenceOf(day({ wrong: ["b1", "b2", "b3"], batches: { b1: { ...NO_ANSWER, deaths: 1 } } }), THREE)).toBe(
      "1 died in B-01. B-02 isn't right. B-03 isn't right.",
    );
    expect(listWords([])).toBe("");
  });

  it("sends only the batches ticked, with their photos to upload first", () => {
    const photo = new File(["x"], "sick.jpg", { type: "image/jpeg" });
    const { body, files } = bodyOf(
      day({ wrong: ["b2"], batches: { b2: { ...NO_ANSWER, deaths: 2, notes: "  Wet  ", photo } } }),
      THREE,
    );
    expect(body.batches).toEqual([expect.objectContaining({ batchId: "b2", deaths: 2, notes: "Wet", photo: null })]);
    expect(files).toEqual([{ field: "batches.0.photo", file: photo }]);
    // All fine: nothing ticked is sent, whatever was ticked before.
    expect(bodyOf(day({ fine: true, wrong: ["b2"] }), THREE).body.batches).toEqual([]);
  });

  it("opens a saved day as it was said; a batch named with nothing to say was fine", () => {
    const saved = answersFrom({
      date: "2026-12-07",
      batches: [
        { ...NO_ANSWER, batchId: "b1", eggs: null, avgWeightGrams: null, photo: { url: "/api/uploads/x", name: "x" } },
        { ...NO_ANSWER, batchId: "b2", eggs: null, avgWeightGrams: null, photo: null },
      ],
    });
    expect(saved).toEqual({
      date: "2026-12-07",
      fine: false,
      wrong: ["b1"],
      batches: { b1: { ...NO_ANSWER, saved: { url: "/api/uploads/x", name: "x" } } },
      medAny: false,
      medicine: [],
      eggs: {},
      storeAny: false,
      finished: [],
      bought: [],
      weights: {},
    });
    expect(answersFrom({ date: "2026-12-07", batches: [] }).fine).toBe(true);
  });

  it("names a few batches and counts many; a vaccine for two doses due ticks each batch once", () => {
    expect(batchesWords(["B-01", "B-02"])).toBe("B-01 and B-02");
    expect(batchesWords(["B-01", "B-02", "B-03", "B-04", "B-05"])).toBe("5 batches");
    const due = ["ibd-1", "ibd-2"].flatMap((key) =>
      ["b1", "b2"].map((batchId) => ({ batchId, key, vaccine: "Gumboro", disease: "Gumboro" })),
    );
    expect(dueFor({ name: "Gumboro vaccine", category: "vaccine" }, due)).toEqual(["b1", "b2"]);
  });
});
