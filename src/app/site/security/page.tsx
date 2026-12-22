import type { Metadata } from "next";
import Link from "next/link";
import { WithdrawSteps } from "@/components/site/pages/withdraw-steps";

export const metadata: Metadata = {
  alternates: { canonical: "/security" },
  title: "Security",
  description:
    "How Fowlex keeps your money and records safe: Paystack payments, withdrawals that need a PIN and a code, two-step sign-in, and backups.",
};

/** How Fowlex keeps money and records safe, in plain words: only what the product really does. */
export default function SecurityPage() {
  return (
    <article className="s-page">
      <div className="s-wrap">
        <h1>Your money and records, kept safe</h1>
        <div className="s-prose">
          <h2>Payments</h2>
          <ul>
            <li>
              Card and bank payments go through Paystack, which is licensed by the Central Bank of Nigeria. Card numbers
              are typed into Paystack, never into Fowlex, and we never see them.
            </li>
            <li>Every charge is shown before anyone confirms a payment, a payout or a withdrawal.</li>
            <li>
              Every payment in and out of your wallet is a line in its statement, and none can be edited or deleted.
            </li>
          </ul>
          <h2>Withdrawals</h2>
          <WithdrawSteps />
          <ul>
            <li>Money leaves your wallet only for your business&apos;s own bank account, checked with the bank.</li>
            <li>Each withdrawal needs the person&apos;s own PIN and a code sent to their email.</li>
            <li>
              A new bank account waits 48 hours before money can go to it, and every owner is told when it changes.
            </li>
            <li>Owners can ask a second owner to approve large withdrawals.</li>
            <li>Fowlex checks a business&apos;s first withdrawal, and any from a phone or computer not seen before.</li>
          </ul>
          <h2>Signing in</h2>
          <ul>
            <li>
              Owners and finance staff must use two-step sign-in: an authenticator app or a passkey (your phone&apos;s
              fingerprint or face).
            </li>
            <li>Passwords are stored only as a hash. Wrong tries lock the account for a while.</li>
            <li>You can see every device signed in to your account and sign any of them out.</li>
          </ul>
          <h2>Who sees what</h2>
          <ul>
            <li>Each business sees only its own records, checked on every request.</li>
            <li>
              Within a business, each person sees only their own farms and what their role needs: a farm hand logs the
              day, and doesn&apos;t see the money.
            </li>
            <li>Fowlex staff sign in with an authenticator or passkey, and every change they make is logged.</li>
          </ul>
          <h2>Your records</h2>
          <ul>
            <li>Every connection to Fowlex is encrypted.</li>
            <li>Records are stored with MongoDB Atlas and backed up, and we practise restoring them.</li>
            <li>
              Your records are yours: export them any time, even after you stop paying. See our{" "}
              <Link href="/privacy">privacy policy</Link>.
            </li>
          </ul>
          <h2>Found a problem?</h2>
          <p>
            If you think you&apos;ve found a security problem, please <Link href="/contact">tell us</Link> straight away
            and don&apos;t share it with anyone else until we&apos;ve fixed it.
          </p>
        </div>
      </div>
    </article>
  );
}
