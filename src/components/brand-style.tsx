import { brandCss, type Palette } from "@/lib/brand/palette";

/**
 * The business's own colours over Fowlex's tokens, for the page it sits in (src/lib/brand). Nothing
 * at all without a palette, so a business with no colours looks exactly like Fowlex. The CSS is
 * built from validated "#RRGGBB" colours only.
 */
export function BrandStyle({ palette, publicPage = false }: { palette: Palette | null; publicPage?: boolean }) {
  const css = brandCss(palette, { publicPage });
  return css ? <style data-brand="" dangerouslySetInnerHTML={{ __html: css }} /> : null;
}
