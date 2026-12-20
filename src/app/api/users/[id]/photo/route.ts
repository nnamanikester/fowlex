import { memberPhoto, photoResponse } from "@/lib/auth/account";
import { apiRoute, HttpError, requireSession } from "@/lib/auth/guard";

/** A teammate's photo (someone in the signed-in person's business), or 404. */
export const GET = apiRoute(async (_request: Request, context: RouteContext<"/api/users/[id]/photo">) => {
  const user = await requireSession();
  const photo = await memberPhoto(user.businessId, (await context.params).id);
  if (!photo) throw new HttpError(404, "not_found", "No photo.");
  return photoResponse(photo);
});
