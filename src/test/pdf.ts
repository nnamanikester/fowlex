import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream } from "pdf-lib";

/**
 * Every colour (fill or stroke) a PDF's pages are drawn with, as "#RRGGBB": what a reader sees in colour (the
 * band, panels, text). Read from the pages' content streams, so it's the file itself, not the kit.
 */
export async function coloursOf(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes);
  const fills = new Set<string>();
  for (const page of pdf.getPages()) {
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray().map((r) => pdf.context.lookup(r)) : [contents];
    for (const stream of streams) {
      if (!(stream instanceof PDFRawStream)) continue;
      const ops = new TextDecoder().decode(decodePDFRawStream(stream).decode());
      for (const [, r, g, b] of ops.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) (?:rg|RG)/g)) {
        const hex = [r, g, b].map((v) =>
          Math.round(Number(v) * 255)
            .toString(16)
            .padStart(2, "0"),
        );
        fills.add(`#${hex.join("").toUpperCase()}`);
      }
    }
  }
  return fills;
}
