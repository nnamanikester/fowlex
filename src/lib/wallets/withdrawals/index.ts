/**
 * The business taking money out of its wallet to its own verified bank account (5.8), in the same
 * hold-then-send order as a payout (src/lib/wallets/payouts.ts, category `withdrawal`):
 *
 * 1. Asked for by someone who may withdraw (src/lib/wallets/security), with their PIN and a
 *    two-step code, within the country's limits, never within 48 hours of a bank change, never
 *    while frozen. The screen sends one idempotency key per request: the same key again is the same
 *    withdrawal (a double tap sends one transfer).
 * 2. In one transaction, the Withdrawal is saved and its total held on the wallet.
 * 3. It waits, if it must: for a second owner (above the business's two-person amount, 24 hours),
 *    then for Fowlex's review (the business's first withdrawal, above the platform's amount, a new
 *    device, too many in an hour). Every owner is emailed.
 * 4. Paystack is asked (the reference is its idempotency key); its answer, the webhook, Check in
 *    the console or the settle pass settle it once: sent (the hold settles, the platform wallet
 *    gives up what left Paystack), failed (released) or returned (reversed). Refused, expired or
 *    cancelled before sending: released.
 */

import "server-only";

export {
  APPROVAL_HOURS,
  withdrawalRules,
  allWithdrawalRules,
  saveWithdrawalRules,
  type WithdrawalRules,
} from "./rules";
export {
  withdrawalView,
  WITHDRAWALS_PAGE,
  withdrawPanel,
  previewWithdrawal,
  type WithdrawalView,
  type WithdrawPanel,
} from "./views";
export { referenceFor, requestWithdrawal } from "./request";
export { approveWithdrawal, declineWithdrawal } from "./approval";
export { sendWithdrawal, settleWithdrawal, syncWithdrawal, settleWaitingWithdrawals } from "./sending";
export { withdrawalQueue, type QueueRow, type FrozenBusiness, type WithdrawalQueue, type QueueAsk } from "./queue";
export { reviewWithdrawal, freezeWithdrawals, retryWithdrawal, accountProblem, remindBankFix } from "./console";
