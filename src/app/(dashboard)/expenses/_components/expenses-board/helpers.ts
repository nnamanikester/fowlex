"use client";

import { formatRange } from "@/lib/dates";

export const day = (d: string) => formatRange({ from: d, to: d });
export const n = (x: number) => x.toLocaleString("en-NG");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const short = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;
