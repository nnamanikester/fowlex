/**
 * The least a batch's birds can sell for and still cover what the batch has cost so far: what's
 * been spent on it, less what its birds have already sold for, spread over the birds still on the
 * farm. Rounded up to the naira, so selling at it never falls short.
 */
export type BreakEven = {
  /** What's still to be made back from the birds left (0 once sales have covered it). */
  toCoverKobo: number;
  /** Sales have already paid back everything spent: whatever the rest sell for is profit. */
  covered: boolean;
  /** The price a bird that covers it; null with no birds left. */
  perBirdKobo: number | null;
  /** The price a kg of live weight that covers it; null until the birds are weighed. */
  perKgKobo: number | null;
};

const upToNaira = (kobo: number) => Math.ceil(kobo / 100) * 100;

export function breakEven({
  costKobo,
  soldKobo,
  liveBirds,
  weightGrams,
}: {
  costKobo: number;
  soldKobo: number;
  liveBirds: number;
  /** A bird's latest weighed weight; null before they're weighed. */
  weightGrams: number | null;
}): BreakEven {
  const toCoverKobo = Math.max(0, costKobo - soldKobo);
  return {
    toCoverKobo,
    covered: costKobo > 0 && toCoverKobo === 0,
    perBirdKobo: liveBirds > 0 ? upToNaira(toCoverKobo / liveBirds) : null,
    perKgKobo: liveBirds > 0 && weightGrams ? upToNaira((toCoverKobo * 1000) / (liveBirds * weightGrams)) : null,
  };
}
