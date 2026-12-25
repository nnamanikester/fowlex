import type { Block } from "../layout";
import { formatNaira } from "@/lib/money";
import { type Built, first, longDay } from "./shared";

/** "+12" or "−3" against the week before; "same as" when equal. */
const against = (now: number, before: number, unit = "") =>
  now === before
    ? "same as the week before"
    : `${now > before ? "up" : "down"} ${Math.abs(now - before).toLocaleString("en-NG")}${unit} on the week before`;

export function weeklySummary(p: {
  name: string;
  origin: string;
  week: { from: string; to: string };
  houses: { house: string; logged: number; days: number }[];
  birds: number;
  deaths: { week: number; before: number };
  feedKg: { week: number; before: number };
  sales: { kobo: number; birds: number; beforeKobo: number };
  moneyIn: number;
  moneyOut: number;
  owed: { kobo: number; overdue: number; overdueKobo: number };
  coming: string[];
}): Built {
  const logged = p.houses.reduce((n, h) => n + h.logged, 0);
  const days = p.houses.reduce((n, h) => n + h.days, 0);
  const short = p.houses.filter((h) => h.logged < h.days);
  const range = `${longDay(p.week.from)} to ${longDay(p.week.to)}`;
  const blocks: Block[] = [{ kind: "text", text: `Here's the farm's week, ${range}.` }];
  if (p.houses.length) {
    blocks.push({
      kind: "table",
      head: ["House", "Days logged"],
      rows: p.houses.map((h) => [h.house, `${h.logged} of ${h.days}`]),
    });
    if (short.length)
      blocks.push({
        kind: "note",
        tone: "warning",
        text: `${short.map((h) => `${h.house} was logged ${h.logged} of ${h.days} days`).join("; ")}. A day not logged is deaths and feed nobody can see later. It takes a minute a house.`,
      });
    blocks.push({ kind: "link", label: "Open the daily log", href: `${p.origin}/log` });
    blocks.push({
      kind: "summary",
      rows: [
        { label: "Birds on the farm", value: p.birds.toLocaleString("en-NG"), strong: true },
        {
          label: "Died this week",
          value: `${p.deaths.week.toLocaleString("en-NG")}, ${against(p.deaths.week, p.deaths.before)}`,
        },
        {
          label: "Feed used",
          value: `${p.feedKg.week.toLocaleString("en-NG")} kg, ${against(p.feedKg.week, p.feedKg.before, " kg")}`,
        },
      ],
    });
    blocks.push({ kind: "link", label: "Open the batches", href: `${p.origin}/batches` });
  }
  blocks.push({
    kind: "summary",
    rows: [
      {
        label: "Sold",
        value: `${formatNaira(p.sales.kobo)}${p.sales.birds ? ` (${p.sales.birds.toLocaleString("en-NG")} birds)` : ""}`,
      },
      { label: "Money in", value: formatNaira(p.moneyIn) },
      { label: "Money out", value: formatNaira(p.moneyOut) },
      {
        label: "Customers owe",
        value: `${formatNaira(p.owed.kobo)}${p.owed.overdue ? `, ${formatNaira(p.owed.overdueKobo)} overdue` : ""}`,
        strong: true,
      },
    ],
  });
  blocks.push({
    kind: "link",
    label: "Open sales for the week",
    href: `${p.origin}/sales?period=custom&from=${p.week.from}&to=${p.week.to}`,
  });
  if (p.coming.length) {
    blocks.push({ kind: "text", text: "**Coming up this week**" });
    blocks.push({ kind: "list", items: p.coming });
  }
  blocks.push({ kind: "button", label: "Open today on the farm", href: `${p.origin}/today` });
  return {
    subject: !days
      ? `Your week: sold ${formatNaira(p.sales.kobo)}`
      : logged === days
        ? "Your week: every day logged"
        : short.length === 1
          ? `Your week: ${short[0].house} missed ${short[0].days - short[0].logged} ${short[0].days - short[0].logged === 1 ? "day" : "days"}`
          : `Your week: ${short.length} houses missed days`,
    preheader: `Died ${p.deaths.week.toLocaleString("en-NG")}, sold ${formatNaira(p.sales.kobo)}, customers owe ${formatNaira(p.owed.kobo)}.`,
    title: "Your farm's week",
    greeting: `Hi ${first(p.name)},`,
    blocks,
    reason: "You get this on Mondays. Turn it off in My account, under Notifications.",
  };
}
