import { dominantColour } from "@/lib/brand/logo";

/**
 * The main colour in the business's logo, read in the browser: the logo drawn small on a canvas,
 * then its most common colourful pixel (dominantColour). Null when the logo won't load, can't be
 * read (another site that doesn't allow it), or has no colour in it.
 */
export async function colourFromLogo(url: string): Promise<string | null> {
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, 64, 64);
    return dominantColour(ctx.getImageData(0, 0, 64, 64).data);
  } catch {
    return null;
  }
}
