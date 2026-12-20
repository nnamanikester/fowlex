import { redirect } from "next/navigation";

/** Security moved into My account. */
export default function SecurityPage() {
  redirect("/account");
}
