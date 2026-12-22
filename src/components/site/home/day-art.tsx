// A day on the farm (remodel R4): a sky strip with the sun's path from sunrise to night over four
// hours, and under each hour the person whose hour it is, on their own phone, doing their part in
// Fowlex. Shown finished (the day done, the sun set, every hour there); DayMotion plays the day by scroll.
import { Phone } from "@/components/site/ui-kit/device";
import { TabBar, TopBar, type Tab } from "@/components/site/ui-kit/chrome";
import { LogStep, MetricCard, SellNow, StatCard, StockGauge } from "@/components/site/ui-kit/screens";
import { ARC, ARC_PATH, DAY_MARKS } from "@/lib/site/day-arc";
import { batchOn } from "@/lib/site/kit-data";

export type DayHour = {
  hour: string;
  title: string;
  body: string;
  who: { name: string; role: string };
  /** What the phone shows, for screen readers. */
  label: string;
  screen: "log" | "store" | "sell" | "overview";
};

const SCREENS: Record<DayHour["screen"], { title: string; tab: Tab; body: () => React.ReactNode }> = {
  log: { title: "Daily log", tab: "log", body: () => <LogStep /> },
  store: {
    title: "Inventory",
    tab: "inventory",
    body: () => (
      <div className="vk-screen">
        <StockGauge />
      </div>
    ),
  },
  sell: { title: "Sales", tab: "more", body: () => <SellNow /> },
  overview: {
    title: "Overview",
    tab: "overview",
    body: () => (
      <div className="vk-screen">
        <StatCard label="Live birds" value={batchOn(26).alive} from={batchOn(26).placed} note="B-2026-05 · Day 26" />
        <MetricCard label="Income this month" valueKobo={2_370_000_000} points={[3, 3, 4, 3, 8, 9, 6, 10]} />
      </div>
    ),
  },
};

const STARS = [
  [820, 30],
  [870, 62],
  [905, 22],
  [940, 74],
  [960, 40],
  [790, 70],
  [985, 98],
] as const;

export function DaySky() {
  const end = ARC[3];
  return (
    <div className="d-sky" aria-hidden>
      <svg viewBox="0 0 1000 180">
        <g data-stars>
          {STARS.map(([x, y]) => (
            <circle key={`${x}${y}`} cx={x} cy={y} r="1.6" className="d-star" />
          ))}
        </g>
        <path d={ARC_PATH} className="d-arc-track" />
        <path d={ARC_PATH} className="d-arc" data-arc />
        {DAY_MARKS.map((m) => (
          <circle key={m.x} cx={m.x} cy={m.y} r="5" className="d-mark" />
        ))}
        <g data-sun>
          <circle cx={end.x} cy={end.y} r="26" className="d-sun-glow" />
          <circle cx={end.x} cy={end.y} r="14" className="d-sun" />
        </g>
        <rect x="0" y="158" width="1000" height="22" className="d-ground" />
      </svg>
    </div>
  );
}

export function DayHourCard({ moment }: { moment: DayHour }) {
  const screen = SCREENS[moment.screen];
  return (
    <li data-hour>
      <span className="d-who" data-who>
        <span className="h-avatar">{moment.who.name[0]}</span>
        {moment.who.name}, {moment.who.role}
      </span>
      <div className="d-phone" data-phone>
        <Phone label={moment.label}>
          <TopBar title={screen.title} />
          {screen.body()}
          <TabBar active={screen.tab} />
        </Phone>
      </div>
      <div className="s-hour" data-text>
        <time>{moment.hour}</time>
      </div>
      <h3 data-text>{moment.title}</h3>
      <p data-text>{moment.body}</p>
    </li>
  );
}
