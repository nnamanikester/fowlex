import { NextResponse } from "next/server";

import { apiRoute, HttpError, requireSession } from "@/lib/auth/guard";
import { isScreenshot } from "@/lib/help/support";
import { storeUpload } from "@/lib/uploads";

/** Keeps a screenshot for a message to Fowlex (multipart `file`, a picture), with the business's uploads. */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireSession();
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!isScreenshot(file)) throw new HttpError(400, "invalid_upload", "Attach a picture (JPEG, PNG or WebP).", "file");
  return NextResponse.json(await storeUpload(user.businessId, file), { status: 201 });
});
