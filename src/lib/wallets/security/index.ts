/**
 * What guards money leaving a business's wallet (withdrawals: src/lib/wallets/withdrawals):
 *
 * - Who: owners (`wallet.withdraw`), and finance only when an owner allows it.
 * - Proof: the person's withdrawal PIN (six digits, hashed like a password, locked 30 minutes after
 *   five wrong tries) and a two-step code. Changing the bank account, the PIN or who may withdraw
 *   takes their password and a two-step code instead.
 * - The two-step code: six digits by email today (the business app has no authenticator for
 *   business people), hashed, single use, for 10 minutes, five tries, at most one every 30 seconds
 *   and five an hour. `secondStep` is the seam: an authenticator (TOTP, as the console uses) can
 *   take its place for people who set one up.
 * - Where to: one verified bank account per business. Adding or changing it emails every owner and
 *   blocks withdrawals for 48 hours.
 * - Owners hear of everything through `notifyOwners`: email today; SMS has a seam there for when
 *   Fowlex chooses a provider (there's none in the app yet).
 */

import "server-only";

export {
  CODE_MINUTES,
  CODE_TRIES,
  CODES_PER_HOUR,
  CODE_GAP_SECONDS,
  PIN_TRIES,
  PIN_LOCK_MINUTES,
  BANK_WAIT_HOURS,
  securityOf,
  mayWithdraw,
  bankReadyAt,
  saveWalletSecurity,
  type SecurityState,
} from "./settings";
export { deviceOf, type Device } from "./devices";
export { CHANNELS, ownersOf, notifyOwners } from "./owners";
export { checkPassword, sendCode, maskEmail, checkCode, secondStep } from "./codes";
export { setPin, pinOf, checkPin } from "./pin";
export { accountLabel, setBank, setFirstBank, setFirstPin } from "./bank";
