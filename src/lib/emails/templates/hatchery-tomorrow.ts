import { type Built, first, longDay } from "./shared";

/** The day before candling, the move to the hatcher, or hatch day. */
export function hatcheryTomorrow(p: {
  name: string;
  farm: string;
  day: string;
  tasks: { what: string; setting: string; eggs: number; incubator: string }[];
  link: string;
}): Built {
  const one = p.tasks.length === 1 ? p.tasks[0] : null;
  return {
    subject: one
      ? `Tomorrow: ${one.what.toLowerCase()} ${one.setting}`
      : `Tomorrow in the hatchery: ${p.tasks.length} jobs`,
    preheader: p.tasks.map((t) => `${t.what} ${t.setting}`).join(", "),
    title: one ? `Tomorrow: ${one.what.toLowerCase()}` : "Tomorrow in the hatchery",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      { kind: "text", text: `On ${longDay(p.day)}, at ${p.farm}:` },
      {
        kind: "list",
        items: p.tasks.map(
          (t) => `**${t.what}**: ${t.setting}, ${t.eggs.toLocaleString("en-NG")} eggs in ${t.incubator}`,
        ),
      },
      { kind: "button", label: "Open the hatchery", href: p.link },
    ],
    reason: "You get this because you keep the farm's daily log.",
  };
}
