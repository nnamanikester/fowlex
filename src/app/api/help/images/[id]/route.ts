import { serveHelpImage } from "../serve";
import { apiRoute, requireSession } from "@/lib/auth/guard";

/** A picture in a help guide, for anyone signed in. */
export const GET = apiRoute(async (_request: Request, { params }: RouteContext<"/api/help/images/[id]">) => {
  await requireSession();
  return serveHelpImage((await params).id);
});
