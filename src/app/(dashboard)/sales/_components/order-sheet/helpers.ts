import { formatRange } from "@/lib/dates";

export type BatchOption = { id: string; code: string; liveBirds: number; birdGrams?: number };
/** `queued`: added with no signal in the flow, still on the phone. */
export type CustomerOption = { id: string; name: string; queued?: string };
export type Row = { key: number; batchId: string; birds: string; kg: string };
/** Eggs on the order: trays and the price a tray. */
export type EggRow = { key: number; trays: string; priceKobo: number | null };
export type Goods = "birds" | "eggs" | "both" | "chicks";

export const day = (d: string) => formatRange({ from: d, to: d });
export const toGrams = (s: string) => Math.round(Number(s.replace(/,/g, "") || 0) * 1000);
export const fromGrams = (g: number) => (g ? String(Math.round(g / 100) / 10) : "");
let keys = 0;
/** A fresh key for a line on the sheet. */
export const nextKey = () => keys++;
