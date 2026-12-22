// The farm cards' drawings (remodel R6): for each kind of farm, its picture in a few strokes, shown
// finished. FarmMotion plays it when the card comes into view and again on hover or focus.
const HOUSE_BIRDS = Array.from({ length: 12 }, (_, i) => ({ x: 34 + (i % 6) * 13, y: 58 + Math.floor(i / 6) * 12 }));
const TRAY_EGGS = Array.from({ length: 15 }, (_, i) => ({ x: 30 + (i % 5) * 15, y: 30 + Math.floor(i / 5) * 15 }));

export function FarmArt({ slug }: { slug: string }) {
  return (
    <svg className="f-art" viewBox="0 0 120 90" aria-hidden>
      {slug === "broilers" && (
        <g>
          <path className="f-line" data-draw d="M18 46 L60 18 L102 46" />
          <path className="f-line" data-draw d="M24 42 V82 H96 V42" />
          {HOUSE_BIRDS.map((b) => (
            <ellipse key={`${b.x}${b.y}`} data-pop cx={b.x} cy={b.y} rx="4.2" ry="3.4" className="f-bird" />
          ))}
        </g>
      )}
      {slug === "layers" && (
        <g>
          <rect className="f-line" data-draw x="18" y="18" width="84" height="54" rx="6" />
          {TRAY_EGGS.map((e) => (
            <ellipse key={`${e.x}${e.y}`} data-pop cx={e.x} cy={e.y} rx="5" ry="6.2" className="f-egg" />
          ))}
        </g>
      )}
      {slug === "hatchery" && (
        <g>
          <path className="f-egg-shell" d="M38 60 C38 34, 82 34, 82 60 C82 78, 38 78, 38 60 Z" />
          <path className="f-line f-crack" data-draw d="M40 52 L48 46 L55 53 L62 45 L69 52 L76 46 L80 51" />
          <g data-hatch>
            <circle cx="60" cy="34" r="11" className="f-chick" />
            <path d="M68 34 L74 36 L68 38 Z" className="f-beak" />
            <circle cx="63" cy="31" r="1.6" className="f-eye" />
          </g>
        </g>
      )}
      {slug === "reports" && (
        <g>
          <path className="f-line" data-draw d="M60 50 L22 24 M60 50 L98 24 M60 50 L60 80" />
          {[
            [22, 24],
            [98, 24],
            [60, 80],
          ].map(([x, y]) => (
            <path
              key={`${x}${y}`}
              data-pop
              className="f-house"
              d={`M${x - 10} ${y} L${x} ${y - 9} L${x + 10} ${y} V${y + 9} H${x - 10} Z`}
            />
          ))}
          <circle data-pop cx="60" cy="50" r="7" className="f-hub" />
        </g>
      )}
    </svg>
  );
}
