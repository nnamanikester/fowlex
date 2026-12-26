import type { GuideInput } from "../catalog";

export const onlinePaymentsAndWallet: GuideInput = {
  slug: "online-payments-and-wallet",
  title: "Take payments online and use your wallet",
  summary: "Customers pay by card or transfer; the money lands in your Fowlex wallet, less the charges.",
  category: "payments",
  body: `With online payments on, customers pay invoices by card, bank app, USSD or transfer through Paystack. The money lands in your Fowlex wallet. You pay suppliers and staff from it, or withdraw it to your bank.

![The Wallet page with what's in the wallet, what can be spent and the transactions](/help/shots/wallet.webp)

## Turn it on

1. Go to [Settings](/settings) and tap **Payments**.
2. Under **How customers pay you**, choose **Online, through Fowlex**.
3. Add the bank account withdrawals go to and set a withdrawal PIN in the wallet.

## Read your wallet

1. Open [Wallet](/wallet).
2. **In the wallet** is everything there. **Held** is money on its way out. **Can be spent** is what's free to use.
3. **In this month** is after charges; **Out this month** is with charges.
4. **Transactions** lists every movement with its charges and the balance after it. Choose **Days**, **Kind** or **In or out** to narrow it.

To add money, tap **Top up**: say how much, then **Bank transfer** or **Card**. Read the sentence, then tap **Get the account** (copy it into your bank app and tap **I've sent it**) or **Pay by card**.

> **Tip:** Before anyone pays, Fowlex shows the split: the amount, Paystack's fee, any Fowlex charge, and what you get.`,
  keywords: [
    "wallet",
    "online payments",
    "paystack",
    "card",
    "transfer",
    "money",
    "balance",
    "top up",
    "charges",
    "pos",
  ],
  pages: ["/wallet", "sheet:top-up"],
  roles: ["owner", "finance"],
  order: 1,
};
