import { apiRoute } from "@/lib/auth/guard";
import { requireSelf } from "@/lib/auth/self";
import { removeDevice, saveDevice } from "@/lib/notify/send";

/** This phone allowed notifications: keep its subscription (`subscription`, the browser's PushSubscription). */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireSelf();
  const body = await request.json().catch(() => ({}));
  await saveDevice(user.accountId, body.subscription, request.headers.get("user-agent") ?? "");
  return new Response(null, { status: 204 });
});

/** This phone turned them off: forget it (`endpoint`). */
export const DELETE = apiRoute(async (request: Request) => {
  const user = await requireSelf();
  const body = await request.json().catch(() => ({}));
  await removeDevice(user.accountId, body.endpoint);
  return new Response(null, { status: 204 });
});
