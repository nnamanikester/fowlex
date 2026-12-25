import { type Built, first } from "./shared";

export function lowStock(p: {
  name: string;
  farm: string;
  items: { name: string; left: string; reorder: string }[];
  link: string;
}): Built {
  return {
    subject:
      p.items.length === 1
        ? `${p.items[0].name} is running low`
        : `${p.items.length} items are running low at ${p.farm}`,
    preheader: p.items.map((i) => `${i.name}: ${i.left} left`).join(", "),
    title: p.items.length === 1 ? `${p.items[0].name} is running low` : "Time to restock",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      { kind: "text", text: "These are at or under their reorder level:" },
      { kind: "list", items: p.items.map((i) => `**${i.name}**: ${i.left} left (reorder below ${i.reorder})`) },
      { kind: "button", label: "Buy more", href: p.link },
    ],
    reason: "You get this as an owner: stock running low is yours to act on.",
  };
}
