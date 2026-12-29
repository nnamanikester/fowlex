/**
 * A breeder flock's usual fertility and hatch of fertile eggs by its age in weeks: low as it comes
 * into lay, best at 28 to 35 weeks, then falling as it ages. A guide from breeder management
 * standards, read between its points.
 */
const STANDARD: [weeks: number, fertility: number, ofFertile: number][] = [
  [24, 85, 82],
  [28, 94, 90],
  [35, 96, 91],
  [45, 93, 88],
  [55, 90, 85],
  [65, 85, 80],
  [75, 80, 75],
];
export function breederStandard(weeks: number) {
  const first = STANDARD[0];
  const last = STANDARD[STANDARD.length - 1];
  if (weeks <= first[0]) return { fertility: first[1], ofFertile: first[2] };
  if (weeks >= last[0]) return { fertility: last[1], ofFertile: last[2] };
  const i = STANDARD.findIndex(([w]) => w >= weeks);
  const [w0, f0, h0] = STANDARD[i - 1];
  const [w1, f1, h1] = STANDARD[i];
  const t = (weeks - w0) / (w1 - w0);
  const at = (a: number, b: number) => Math.round((a + (b - a) * t) * 10) / 10;
  return { fertility: at(f0, f1), ofFertile: at(h0, h1) };
}
