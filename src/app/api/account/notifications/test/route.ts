import { apiRoute, HttpError } from "@/lib/auth/guard";
import { requireSelf } from "@/lib/auth/self";
import { notify } from "@/lib/notify/send";
import { limit, RULES } from "@/lib/rate-limit";

/** A test notification to every phone of theirs, so they see it works. */
export const POST = apiRoute(async () => {
  const user = await requireSelf();
  await limit(RULES.notifyTestAccount, user.accountId);
  const out = await notify(user.accountId, {
    kind: "test",
    title: "Fowlex notifications are on",
    body: "This is how Fowlex will remind you when the day isn't logged.",
    url: "/",
    tag: "test",
  });
  if (out.skipped === "not-configured")
    throw new HttpError(503, "not_configured", "Notifications aren't set up on Fowlex yet. Tell Fowlex.");
  if (!out.sent) throw new HttpError(409, "no_device", "Turn notifications on for this phone first.");
  return Response.json(out);
});
