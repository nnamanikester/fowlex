import { apiRoute, requireSession } from "@/lib/auth/guard";
import { requireSelf } from "@/lib/auth/self";
import { choicesOf, setChoices } from "@/lib/notify/send";

/** Their phone notifications: what they get, quiet hours, how many phones, and the server's public key. */
export const GET = apiRoute(async () => {
  const user = await requireSession();
  return Response.json(await choicesOf(user.accountId, user.role));
});

/** Changes what they get (`log`, `weekly`) or their quiet hours (`quietFrom`, `quietTo`, "HH:MM"). */
export const PATCH = apiRoute(async (request: Request) => {
  const user = await requireSelf();
  const body = await request.json().catch(() => ({}));
  return Response.json(await setChoices(user.accountId, body, user.role));
});
