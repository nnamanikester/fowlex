/**
 * The Markdown guides are written in, read into a small tree the app renders with React
 * (src/components/help/markdown.tsx). Only what a short how-to needs: headings, paragraphs,
 * numbered and bulleted lists, a tip box (a `>` quote), images on their own line, and bold,
 * italics, code and links inside a line.
 *
 * Safe by construction: nothing is ever passed to the page as HTML. Raw HTML is just text (React
 * escapes it), and a link or image whose address isn't https or a path in the app (`/…`) is dropped
 * (a link keeps its words). Pure: the console's preview, the app and search all read it.
 */

export type Inline =
  | { t: "text"; v: string }
  | { t: "strong"; c: Inline[] }
  | { t: "em"; c: Inline[] }
  | { t: "code"; v: string }
  | { t: "link"; href: string; c: Inline[] };

export type Block =
  | { t: "h"; level: 2 | 3; c: Inline[] }
  | { t: "p"; c: Inline[] }
  | { t: "ol"; start: number; items: Inline[][] }
  | { t: "ul"; items: Inline[][] }
  | { t: "tip"; c: Inline[][] }
  | { t: "img"; src: string; alt: string };

/**
 * An address a guide may point to: https anywhere, or a path in the app ("/inventory", not
 * "//elsewhere"). Anything else (javascript:, data:, http:, a bare word) is null.
 */
export function safeUrl(raw: string): string | null {
  const url = raw.trim();
  if (!url || /[\s\\<>"']/.test(url)) return null;
  if (url.startsWith("/")) return url.startsWith("//") ? null : url;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

const IMAGE = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/;
const HEADING = /^(#{1,3})\s+(.+?)\s*#*$/;
const ORDERED = /^(\d{1,3})[.)]\s+(.*)$/;
const BULLET = /^[-*+]\s+(.*)$/;
const QUOTE = /^>\s?(.*)$/;

/** Reads a guide's Markdown into blocks. Never throws: anything it doesn't know is a paragraph. */
export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: { kind: "ol" | "ul"; start: number; items: string[] } | null = null;
  let tip: string[] | null = null;

  const flushPara = () => {
    if (para.length) blocks.push({ t: "p", c: parseInline(para.join(" ")) });
    para = [];
  };
  const flushList = () => {
    if (!list) return;
    const items = list.items.map((item) => parseInline(item));
    blocks.push(list.kind === "ol" ? { t: "ol", start: list.start, items } : { t: "ul", items });
    list = null;
  };
  const flushTip = () => {
    if (!tip) return;
    // Blank quote lines split it into paragraphs.
    const paras = tip
      .join("\n")
      .split(/\n\s*\n/)
      .map((p) => p.replace(/\n/g, " ").trim())
      .filter(Boolean);
    if (paras.length) blocks.push({ t: "tip", c: paras.map(parseInline) });
    tip = null;
  };
  const flush = () => {
    flushPara();
    flushList();
    flushTip();
  };

  for (const raw of lines) {
    const line = raw.trim();
    const quote = QUOTE.exec(line);
    if (quote) {
      flushPara();
      flushList();
      (tip ??= []).push(quote[1]);
      continue;
    }
    flushTip();
    if (!line) {
      flushPara();
      // A blank line between items keeps the list going; anything else after it ends it.
      continue;
    }
    const image = IMAGE.exec(line);
    if (image) {
      flush();
      const src = safeUrl(image[2]);
      if (src) blocks.push({ t: "img", src, alt: image[1].trim() });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({ t: "h", level: heading[1].length === 3 ? 3 : 2, c: parseInline(heading[2]) });
      continue;
    }
    const ordered = ORDERED.exec(line);
    const bullet = BULLET.exec(line);
    if (ordered || bullet) {
      flushPara();
      const kind = ordered ? "ol" : "ul";
      if (list && list.kind !== kind) flushList();
      list ??= { kind, start: ordered ? Number(ordered[1]) : 1, items: [] };
      list.items.push((ordered ? ordered[2] : bullet![1]).trim());
      continue;
    }
    // An indented line under a list item carries on that item; anything else is a paragraph.
    if (list && /^\s+/.test(raw) && !para.length) {
      list.items[list.items.length - 1] += ` ${line}`;
      continue;
    }
    flushList();
    para.push(line);
  }
  flush();
  return blocks;
}

/** Bold, italics, code and links inside one line. Unclosed marks are plain text. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let plain = "";
  const push = (node: Inline) => {
    if (plain) out.push({ t: "text", v: plain });
    plain = "";
    out.push(node);
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length && /[\\`*_[\]()!>#-]/.test(text[i + 1])) {
      plain += text[i + 1];
      i += 2;
      continue;
    }
    if (ch === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i + 1) {
        push({ t: "code", v: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (text.startsWith("**", i) || text.startsWith("__", i)) {
      const mark = text.slice(i, i + 2);
      const end = text.indexOf(mark, i + 2);
      if (end > i + 2) {
        push({ t: "strong", c: parseInline(text.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
      // Never closed: both marks are plain.
      plain += mark;
      i += 2;
      continue;
    }
    if ((ch === "*" || ch === "_") && text[i + 1] !== ch && text[i + 1] !== " ") {
      const end = text.indexOf(ch, i + 1);
      // Inside a word (snake_case) an underscore is just an underscore.
      const inWord = ch === "_" && /\w/.test(text[i - 1] ?? "");
      if (end > i + 1 && !inWord) {
        push({ t: "em", c: parseInline(text.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    if (ch === "[") {
      const link = /^\[([^\]]+)\]\(([^)\s]*)\)/.exec(text.slice(i));
      if (link) {
        const href = safeUrl(link[2]);
        const words = parseInline(link[1]);
        if (href) push({ t: "link", href, c: words });
        else for (const w of words) push(w);
        i += link[0].length;
        continue;
      }
    }
    plain += ch;
    i++;
  }
  if (plain) out.push({ t: "text", v: plain });
  return out;
}

const inlineText = (nodes: Inline[]): string =>
  nodes.map((n) => (n.t === "text" || n.t === "code" ? n.v : inlineText(n.c))).join("");

/** A guide's words without the Markdown, for search and short previews. */
export function plainText(source: string): string {
  return parseMarkdown(source)
    .map((b) => {
      if (b.t === "img") return b.alt;
      if (b.t === "ol" || b.t === "ul") return b.items.map(inlineText).join(" ");
      if (b.t === "tip") return b.c.map(inlineText).join(" ");
      return inlineText(b.c);
    })
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The images a guide shows, for the console (what's uploaded, what's missing its words). */
export const imagesOf = (source: string) =>
  parseMarkdown(source).flatMap((b) => (b.t === "img" ? [{ src: b.src, alt: b.alt }] : []));
