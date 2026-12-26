import { formatNaira } from "@/lib/money";
import { type Built, longDay } from "./shared";

export function supplierPaid(p: {
  supplier: string;
  farm: string;
  amountKobo: number;
  forWhat: string;
  number: string;
  account: string;
  date: string;
}): Built {
  return {
    subject: `${p.farm} sent you ${formatNaira(p.amountKobo)}`,
    preheader: `For ${p.forWhat}. It should be in your account now.`,
    title: "Payment sent",
    greeting: `Hello ${p.supplier},`,
    blocks: [
      {
        kind: "text",
        text: `${p.farm} has paid you. It should be in your account now; your bank's alert has the details too.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Amount", value: formatNaira(p.amountKobo), strong: true },
          { label: "For", value: p.forWhat },
          { label: "Our reference", value: p.number },
          { label: "To", value: p.account },
          { label: "On", value: longDay(p.date) },
        ],
      },
    ],
    reason: `You get this as a supplier to ${p.farm}.`,
  };
}
