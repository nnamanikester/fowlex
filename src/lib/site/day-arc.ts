// Safe for the browser: data only.
//
// The day's sun path (remodel R4): one dome across the sky strip, sunrise on the left, night on the
// right, in the strip's own 1000 × 180 units. The four hours sit under the four columns below it, so
// each mark is where the arc crosses its column's middle.

type Pt = { x: number; y: number };

/** The arc as a cubic Bézier: start, two pulls, end. */
export const ARC: [Pt, Pt, Pt, Pt] = [
  { x: 30, y: 158 },
  { x: 290, y: -36 },
  { x: 710, y: -36 },
  { x: 970, y: 158 },
];
export const ARC_PATH = `M ${ARC[0].x} ${ARC[0].y} C ${ARC[1].x} ${ARC[1].y}, ${ARC[2].x} ${ARC[2].y}, ${ARC[3].x} ${ARC[3].y}`;

/** The point at `t` (0 to 1) along the curve's parameter. */
export function arcPoint(t: number): Pt {
  const u = 1 - t;
  const [a, b, c, d] = ARC;
  const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return { x: k[0] * a.x + k[1] * b.x + k[2] * c.x + k[3] * d.x, y: k[0] * a.y + k[1] * b.y + k[2] * c.y + k[3] * d.y };
}

const SAMPLES = 400;
const table = (() => {
  const out: { t: number; len: number; x: number }[] = [];
  let len = 0;
  let prev = arcPoint(0);
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const p = arcPoint(t);
    len += Math.hypot(p.x - prev.x, p.y - prev.y);
    out.push({ t, len, x: p.x });
    prev = p;
  }
  return out;
})();
const total = table[table.length - 1].len;

/** Where the arc is above `x`: the point, and how far along its length that is (0 to 1). */
export function markAt(x: number) {
  const i = table.findIndex((r) => r.x >= x);
  const row = table[Math.max(0, i)];
  const p = arcPoint(row.t);
  return { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, progress: row.len / total };
}

/** The four hours' marks, under the middles of four equal columns. */
export const DAY_MARKS = [125, 375, 625, 875].map(markAt);
