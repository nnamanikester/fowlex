import "server-only";

import { lineAmount, orderTotal } from "../rules";

import { type OrderView } from "./views";

/** Each line's amount and the total, for showing a delivered order. */
export const amounts = (o: Pick<OrderView, "lines" | "deliveryKobo">) => ({
  lines: o.lines.map(lineAmount),
  totalKobo: orderTotal(o),
});
