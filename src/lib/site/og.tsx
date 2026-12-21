import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

/** Share images are 1200×630, the size every network shows large. */
export const OG_SIZE = { width: 1200, height: 630 };
export const OG_TYPE = "image/png";

const here = (...p: string[]) => path.join(process.cwd(), "src", "lib", "site", ...p);
const dataUri = async (file: string, type: string) =>
  `data:${type};base64,${(await readFile(file)).toString("base64")}`;

/**
 * A page's share image (Open Graph and X): Fowlex's logo, the page's words in Urbanist on the
 * site's cream, and the real product beside them, a laptop screen with Sell now on a phone in front.
 * Built when the site is (the pictures and fonts are read from disk then).
 */
/* eslint-disable @next/next/no-img-element -- next/og draws plain <img> into a PNG; next/image has no place here. */
export async function siteOgImage({ kicker, title }: { kicker: string; title: string }) {
  const [bold, medium, screen, phone, logo] = await Promise.all([
    readFile(here("fonts", "urbanist-800.ttf")),
    readFile(here("fonts", "urbanist-500.ttf")),
    dataUri(here("og", "overview.jpg"), "image/jpeg"),
    dataUri(here("og", "phone-sell.jpg"), "image/jpeg"),
    dataUri(path.join(process.cwd(), "public", "brand", "fowlex-logo-horizontal-color.svg"), "image/svg+xml"),
  ]);
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        background: "#fbf6ee",
        position: "relative",
        fontFamily: "Urbanist",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", width: 560, padding: "56px 0 56px 64px" }}>
        <img src={logo} width={170} height={60} alt="" />
        <div style={{ display: "flex", marginTop: 56, fontSize: 26, fontWeight: 500, color: "#9c4321" }}>{kicker}</div>
        <div
          style={{
            display: "flex",
            marginTop: 14,
            fontSize: title.length > 40 ? 54 : 64,
            fontWeight: 800,
            lineHeight: 1.02,
            letterSpacing: -2,
            color: "#0e212a",
          }}
        >
          {title}
        </div>
        <div style={{ display: "flex", marginTop: "auto", fontSize: 24, fontWeight: 500, color: "#3d4c52" }}>
          fowlex.com
        </div>
      </div>
      <div
        style={{
          display: "flex",
          position: "absolute",
          left: 600,
          top: 70,
          width: 760,
          borderRadius: 16,
          overflow: "hidden",
          boxShadow: "0 30px 60px rgba(14,33,42,0.35)",
        }}
      >
        <img src={screen} width={760} height={475} alt="" />
      </div>
      <div
        style={{
          display: "flex",
          position: "absolute",
          left: 560,
          top: 250,
          width: 190,
          padding: 6,
          borderRadius: 30,
          background: "#0e212a",
          boxShadow: "0 24px 40px rgba(14,33,42,0.5)",
        }}
      >
        <img src={phone} width={178} height={385} alt="" style={{ borderRadius: 24 }} />
      </div>
      <div
        style={{
          display: "flex",
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: 14,
          background: "#9c4321",
        }}
      />
    </div>,
    {
      ...OG_SIZE,
      fonts: [
        { name: "Urbanist", data: bold, weight: 800, style: "normal" },
        { name: "Urbanist", data: medium, weight: 500, style: "normal" },
      ],
    },
  );
}
