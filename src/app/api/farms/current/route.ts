import { NextResponse } from "next/server";

import { apiRoute, requireSession } from "@/lib/auth/guard";
import { chooseFarm } from "@/lib/farms/service";
import { FARM_COOKIE } from "@/lib/farms/view";

/** Moves to another farm, or to every farm: remembered in this browser for the next year. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requireSession();
  const body = (await request.json().catch(() => ({}))) as { farm?: unknown };
  const farm = await chooseFarm(actor, body.farm);
  const response = NextResponse.json({ farm });
  response.cookies.set(FARM_COOKIE, farm, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 365 * 24 * 60 * 60,
  });
  return response;
});
