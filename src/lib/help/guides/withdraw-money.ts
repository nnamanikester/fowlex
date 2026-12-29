import type { GuideInput } from "../catalog";

export const withdrawMoney: GuideInput = {
  slug: "withdraw-money",
  title: "Withdraw money to your bank",
  summary: "Move money from your Fowlex wallet to the business's own bank account, with your PIN and a code.",
  category: "payments",
  body: `Withdrawals go only to the business's own bank account, checked with the bank.

## Before your first withdrawal

1. Open [Wallet](/wallet). Under **Withdraw**, tap **Add the account** and add the business's bank account. You confirm with your password and a code from your email.
2. Tap **Set a PIN** and choose six numbers. Don't use your birthday or 123456.

## Withdraw

1. On [Wallet](/wallet), tap **Withdraw**.
2. Enter the **Amount**. The hint shows how much can be withdrawn now.
3. Check the charges shown under it.
4. Type your **Withdrawal PIN**.
5. Tap **Email me a code** and type the **Code from your email**.
6. Tap **Withdraw ₦…**.

It shows under **Withdrawals** as **On its way** until the bank confirms. If it doesn't go, the money comes back to the wallet.

Owners can tap **Change** to let finance withdraw, or to need another owner's approval above an amount.

> **Tip:** Changed the bank account? For safety, withdrawals wait a little while before they start.`,
  keywords: ["withdraw", "withdrawal", "cash out", "bank", "transfer", "money", "pin", "payout", "wallet"],
  pages: ["sheet:withdraw"],
  roles: ["owner", "finance"],
  order: 2,
};
