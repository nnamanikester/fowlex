import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { memberPhoto, photoResponse } from "@/lib/auth/account";
import { HttpError } from "@/lib/auth/guard";

/** A business person's photo, for the console's People (businesses.read), or 404. */
export const GET = adminRoute(
  async (_request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/people/[userId]/photo">) => {
    await requireAdminPermission("businesses.read");
    const { id, userId } = await params;
    const photo = await memberPhoto(id, userId);
    if (!photo) throw new HttpError(404, "not_found", "No photo.");
    return photoResponse(photo);
  },
);
