import { endDevice } from "@/lib/auth/devices";
import { apiRoute, HttpError } from "@/lib/auth/guard";
import { requireSelf } from "@/lib/auth/self";
import { logAccountEvent } from "@/lib/auth/service";
import { Types } from "mongoose";

/** Signs one of their devices out (this one too: it's signed out at once). */
export const DELETE = apiRoute(async (_request: Request, context: RouteContext<"/api/account/devices/[id]">) => {
  const user = await requireSelf();
  if (!(await endDevice(user.accountId, (await context.params).id)))
    throw new HttpError(404, "not_found", "That device is signed out already.");
  await logAccountEvent("device_signed_out", new Types.ObjectId(user.accountId));
  return new Response(null, { status: 204 });
});
