import { INK } from "@/lib/brand/colour";
import { emailColours, type Palette } from "@/lib/brand/palette";

const RED = "#BA2234";
const CREAM = "#FBF6EE";

/**
 * How the colours will look where customers see them: an invoice's head, an email's button and the
 * order page's header, drawn the way each really is (pdf.ts, emails/layout.ts, the order page).
 * Fowlex's own look when there's no palette.
 */
export function BrandPreview({ palette, name }: { palette: Palette | null; name: string }) {
  const email = emailColours(palette);
  const tile = palette?.primary.base ?? INK;
  const tileInk = palette?.primary.ink ?? CREAM;
  const header = palette?.primary.deep ?? INK;
  const cta = palette?.accent.deep ?? RED;
  const initial = name.trim()[0]?.toUpperCase() ?? "F";
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <figure aria-label="Invoice" className="overflow-hidden rounded-lg border border-line bg-white text-[#0E212A]">
        <div data-part="band" className="h-1.5" style={{ background: palette?.primary.base ?? RED }} />
        <div className="flex items-start justify-between gap-3 p-4">
          <div className="flex items-center gap-2">
            <span
              data-part="tile"
              className="grid size-8 place-items-center rounded-md text-sm font-bold"
              style={{ background: tile, color: tileInk }}
            >
              {initial}
            </span>
            <span className="text-sm font-semibold">{name}</span>
          </div>
          <div className="text-right">
            <p className="text-lg font-semibold leading-none">Invoice</p>
            <p className="mt-1 text-xs text-[#55636A]">INV-2026-0001</p>
          </div>
        </div>
        <div className="mx-4 mb-4 flex justify-between border-t-2 pt-2 text-sm font-bold" style={{ borderColor: tile }}>
          <span>Total</span>
          <span className="num">₦850,000.00</span>
        </div>
        <figcaption className="sr-only">An invoice&apos;s head and total</figcaption>
      </figure>

      <figure aria-label="Email" className="overflow-hidden rounded-lg border border-line bg-white text-[#0E212A]">
        <div className="h-1" style={{ background: email.band }} />
        <div className="space-y-3 p-4">
          <p className="text-sm font-bold">Invoice INV-2026-0001</p>
          <span
            data-part="button"
            className="inline-block rounded-lg px-4 py-2 text-sm font-bold"
            style={{ background: email.button, color: email.buttonInk }}
          >
            Pay now
          </span>
          <p className="text-xs">
            <span data-part="link" className="underline" style={{ color: email.link }}>
              Or view it online
            </span>
          </p>
        </div>
        <figcaption className="sr-only">An email&apos;s button and link</figcaption>
      </figure>

      <figure aria-label="Order page" className="overflow-hidden rounded-lg border border-line bg-white">
        <div data-part="header" className="space-y-2 p-4 text-white" style={{ background: header }}>
          <p className="text-sm font-semibold">{name}</p>
          <p className="text-lg font-bold leading-tight">Fresh broilers, ready now</p>
        </div>
        <div className="p-4">
          <span
            data-part="cta"
            className="block rounded-lg px-4 py-2 text-center text-sm font-bold text-white"
            style={{ background: cta }}
          >
            Place order
          </span>
        </div>
        <figcaption className="sr-only">The order page&apos;s header and button</figcaption>
      </figure>
    </div>
  );
}
