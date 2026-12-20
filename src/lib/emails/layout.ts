/**
 * Fowlex's emails: one layout every email is built from, written for every mail app there is.
 *
 * - Tables for layout and inline styles throughout: Gmail strips <style> in some places and
 *   Outlook on Windows renders with Word, so nothing depends on CSS it can't see.
 * - 600px wide and fluid below it; a phone gets fuller padding and full-width buttons from one
 *   media query, and the email still reads where media queries are ignored.
 * - The button is "bulletproof": a padded table cell (every client) with a VML shape for Outlook.
 * - A hidden preview line for the inbox list; a plain-text version of everything.
 * - Light by design, with dark-mode colours for the apps that support them (Apple Mail, Outlook).
 * - Images only for the logo (a PNG: no app shows SVG), with alt text, so it reads with images off.
 *
 * Brand: Charcoal #0E212A for text and buttons, Comb Red #BA2234 for the top rule, Cream #FBF6EE
 * behind (brand/README.md). A business with its own colours (Settings → Brand) gets them on the
 * top band, buttons, links and bullets instead, with text on them that reads (src/lib/brand); the
 * neutrals and the notes' status colours stay Fowlex's.
 */

import { emailColours, type Palette } from "@/lib/brand/palette";

/** Where "Sent with Fowlex", at the foot of every email and PDF a business sends, leads. */
export const FOWLEX_URL = "https://fowlex.com";

export type Brand = {
  /** The business's name, as its customers and staff know it. */
  name: string;
  /** Absolute URL of the farm's logo (a PNG or JPEG), or null for the Fowlex mark and the name. */
  logoUrl: string | null;
  /** Where the app lives, for links and the Fowlex logo. */
  origin: string;
  address?: string;
  phone?: string;
  email?: string;
  /** The business's own colours, or none for Fowlex's. */
  colours?: Palette | null;
};

type Colours = ReturnType<typeof emailColours>;

export type Tone = "info" | "success" | "warning" | "danger";

export type Block =
  | { kind: "text"; text: string }
  /** Label and value rows: an invoice's amount, due date and number. `strong` rows stand out. */
  | { kind: "summary"; rows: { label: string; value: string; strong?: boolean }[] }
  /** A small table: column heads, then rows; the last column aligns right (money). */
  | { kind: "table"; head: string[]; rows: string[][]; foot?: string[] }
  | { kind: "note"; tone: Tone; title?: string; text: string }
  | { kind: "button"; label: string; href: string }
  /** A quiet link under a button ("Or open it in Fowlex"). */
  | { kind: "link"; label: string; href: string }
  | { kind: "list"; items: string[] }
  | { kind: "code"; label: string; value: string }
  /** A picture across the email (a What's new slide's): an https address, with what it shows. */
  | { kind: "image"; src: string; alt: string };

export type EmailContent = {
  /** One line shown after the subject in the inbox list, never in the email itself. */
  preheader: string;
  title: string;
  /** "Hello Ada," */
  greeting?: string;
  blocks: Block[];
  /** Why they're getting it, under the footer ("You get this as an owner of …"). */
  reason?: string;
  /** An address loaded as a 1×1 picture when the email is opened, to count opens. */
  pixel?: string;
};

const C = {
  ink: "#0E212A",
  muted: "#55636A",
  subtle: "#7A858A",
  line: "#E7E0D4",
  canvas: "#FBF6EE",
  card: "#FFFFFF",
  red: "#BA2234",
  soft: "#F6F1E8",
  tones: {
    info: { bg: "#EAF2F5", border: "#3A7A92", ink: "#1F4E60" },
    success: { bg: "#E9F5EE", border: "#2E7D4F", ink: "#1D5135" },
    warning: { bg: "#FDF3E1", border: "#B7791F", ink: "#6B4710" },
    danger: { bg: "#FBEAEA", border: "#BA2234", ink: "#7A1622" },
  },
} as const;
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** Text into HTML, safely: every value from a person or a record goes through this. */
export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
/** Only web and mail links in an href: nothing a client could run. */
const safeHref = (href: string) => (/^(https?:|mailto:|tel:)/i.test(href) ? esc(href) : "#");
/** Paragraph text: escaped, with **bold** kept and line breaks. */
const rich = (s: string) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, `<strong class="fx-strong" style="color:inherit;font-weight:700;">$1</strong>`)
    .replace(/\n/g, "<br>");
const plain = (s: string) => s.replace(/\*\*(.+?)\*\*/g, "$1");

function blockHtml(b: Block, E: Colours): string {
  switch (b.kind) {
    case "text":
      return `<p style="margin:0 0 16px;font-size:16px;line-height:26px;color:${C.ink};">${rich(b.text)}</p>`;
    case "summary":
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="fx-panel" style="margin:4px 0 20px;border-collapse:separate;background:${C.soft};border-radius:10px;border:1px solid ${C.line};">
${b.rows
  .map(
    (r, i) => `<tr>
<td style="padding:${i ? "10px" : "14px"} 18px ${i === b.rows.length - 1 ? "14px" : "10px"};font-size:14px;line-height:20px;color:${C.muted};${i ? `border-top:1px solid ${C.line};` : ""}">${esc(r.label)}</td>
<td align="right" style="padding:${i ? "10px" : "14px"} 18px ${i === b.rows.length - 1 ? "14px" : "10px"};font-size:${r.strong ? "18px" : "14px"};line-height:22px;font-weight:${r.strong ? 800 : 600};color:${C.ink};font-variant-numeric:tabular-nums;${i ? `border-top:1px solid ${C.line};` : ""}">${esc(r.value)}</td>
</tr>`,
  )
  .join("\n")}
</table>`;
    case "table": {
      const last = b.head.length - 1;
      const cell = (v: string, i: number, style: string) =>
        `<td ${i === last ? 'align="right" ' : ""}style="padding:10px 8px;font-size:14px;line-height:20px;${style}">${esc(v)}</td>`;
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px;border-collapse:collapse;">
<tr>${b.head.map((h, i) => cell(h, i, `color:${C.subtle};font-size:12px;font-weight:600;border-bottom:1px solid ${C.line};`)).join("")}</tr>
${b.rows.map((r) => `<tr>${r.map((v, i) => cell(v, i, `color:${C.ink};border-bottom:1px solid ${C.line};`)).join("")}</tr>`).join("\n")}
${b.foot ? `<tr>${b.foot.map((v, i) => cell(v, i, `color:${C.ink};font-weight:800;`)).join("")}</tr>` : ""}
</table>`;
    }
    case "note": {
      const t = C.tones[b.tone];
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px;">
<tr><td class="fx-note" style="background:${t.bg};border-left:4px solid ${t.border};border-radius:8px;padding:14px 16px;font-size:14px;line-height:22px;color:${t.ink};">
${b.title ? `<strong style="display:block;margin-bottom:2px;font-size:15px;">${esc(b.title)}</strong>` : ""}${rich(b.text)}
</td></tr></table>`;
    }
    case "button":
      return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" class="fx-button" style="margin:8px 0 20px;">
<tr><td align="center" bgcolor="${E.button}" class="fx-btn" style="border-radius:10px;background:${E.button};">
<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${safeHref(b.href)}" style="height:48px;v-text-anchor:middle;width:260px;" arcsize="20%" stroke="f" fillcolor="${E.button}"><w:anchorlock/><center style="color:${E.buttonInk};font-family:Arial,sans-serif;font-size:16px;font-weight:bold;">${esc(b.label)}</center></v:roundrect><![endif]-->
<!--[if !mso]><!--><a href="${safeHref(b.href)}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:700;color:${E.buttonInk};text-decoration:none;border-radius:10px;">${esc(b.label)}</a><!--<![endif]-->
</td></tr></table>`;
    case "link":
      return `<p style="margin:-8px 0 20px;font-size:13px;line-height:20px;color:${C.muted};"><a href="${safeHref(b.href)}" target="_blank" class="fx-link" style="color:${E.link};text-decoration:underline;">${esc(b.label)}</a></p>`;
    case "list":
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">
${b.items.map((i) => `<tr><td width="18" valign="top" style="font-size:16px;line-height:24px;color:${E.bullet};">&#8226;</td><td style="font-size:15px;line-height:24px;color:${C.ink};padding-bottom:6px;">${rich(i)}</td></tr>`).join("\n")}
</table>`;
    case "image":
      return `<img src="${safeHref(b.src)}" alt="${esc(b.alt)}" width="520" style="display:block;width:100%;max-width:520px;height:auto;border:0;border-radius:12px;margin:0 0 16px;" />`;
    case "code":
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px;">
<tr><td class="fx-code-box" style="border:1px dashed ${C.line};border-radius:10px;padding:14px 18px;">
<span class="fx-code-label" style="display:block;font-size:12px;line-height:18px;color:${C.subtle};">${esc(b.label)}</span>
<span class="fx-code" style="display:block;font-size:22px;line-height:30px;font-weight:800;letter-spacing:1px;color:${C.ink};font-family:'SFMono-Regular',Menlo,Consolas,monospace;">${esc(b.value)}</span>
</td></tr></table>`;
  }
}

function blockText(b: Block): string {
  switch (b.kind) {
    case "text":
      return plain(b.text);
    case "summary":
      return b.rows.map((r) => `${r.label}: ${r.value}`).join("\n");
    case "table":
      return [b.head.join(" | "), ...b.rows.map((r) => r.join(" | ")), ...(b.foot ? [b.foot.join(" | ")] : [])].join(
        "\n",
      );
    case "note":
      return [b.title, plain(b.text)].filter(Boolean).join("\n");
    case "button":
    case "link":
      return `${b.label}: ${b.href}`;
    case "list":
      return b.items.map((i) => `- ${plain(i)}`).join("\n");
    case "code":
      return `${b.label}: ${b.value}`;
    case "image":
      return `[${b.alt}]`;
  }
}

/** The email as HTML for every mail app, and as plain text. */
export function renderEmail(content: EmailContent, brand: Brand): { html: string; text: string } {
  const E = emailColours(brand.colours ?? null);
  // In dark mode Fowlex's charcoal button turns cream; a business's own colour stays itself.
  const darkButton = brand.colours
    ? `.fx-card .fx-btn{background:${E.button}!important;}
.fx-card .fx-btn a{color:${E.buttonInk}!important;}
.fx-card a.fx-link{color:${E.darkLink}!important;}`
    : `.fx-card .fx-btn{background:#EDE8DF!important;}
.fx-card .fx-btn a{color:#0E212A!important;}`;
  const logo = brand.logoUrl
    ? `<img src="${safeHref(brand.logoUrl)}" alt="${esc(brand.name)}" height="44" style="display:block;height:44px;width:auto;max-width:200px;border:0;outline:none;">`
    : `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="middle" style="padding-right:10px;"><img src="${safeHref(`${brand.origin}/brand/email/fowlex-icon.png`)}" alt="" width="36" height="36" style="display:block;width:36px;height:36px;border:0;border-radius:8px;"></td>
<td valign="middle" style="font-size:18px;line-height:22px;font-weight:800;color:${C.ink};" class="fx-ink">${esc(brand.name)}</td>
</tr></table>`;
  const contact = [brand.address, brand.phone, brand.email].filter((x): x is string => !!x);
  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(content.title)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<style>
body{margin:0;padding:0;width:100%!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
table{border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;}
img{-ms-interpolation-mode:bicubic;}
a{color:${E.link};}
@media only screen and (max-width:620px){
.fx-card{width:100%!important;border-radius:0!important;}
.fx-pad{padding-left:20px!important;padding-right:20px!important;}
.fx-title{font-size:22px!important;line-height:30px!important;}
.fx-button,.fx-button td,.fx-button a{width:100%!important;display:block!important;text-align:center!important;box-sizing:border-box!important;}
}
@media (prefers-color-scheme:dark){
.fx-body,.fx-canvas{background:#0A1317!important;}
.fx-card{background:#111D22!important;}
.fx-card p,.fx-card td,.fx-ink,.fx-title{color:#EDE8DF!important;}
.fx-card .fx-note{background:#1B2A30!important;color:#D9E2E5!important;}
${darkButton}
.fx-panel{background:#16252B!important;border-color:#24363D!important;}
.fx-foot,.fx-foot td,.fx-foot p{color:#93A1A6!important;}
.fx-card .fx-code{color:#FFFFFF!important;}
.fx-card .fx-code-label{color:#93A1A6!important;}
.fx-card .fx-code-box{border-color:#3A4F57!important;}
}
</style>
</head>
<body class="fx-body" style="margin:0;padding:0;background:${C.canvas};font-family:${FONT};">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${C.canvas};opacity:0;">${esc(content.preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="fx-canvas" style="background:${C.canvas};">
<tr><td align="center" style="padding:28px 12px;">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="fx-card" style="width:600px;max-width:600px;background:${C.card};border-radius:14px;overflow:hidden;border:1px solid ${C.line};">
<tr><td style="height:4px;line-height:4px;font-size:4px;background:${E.band};">&nbsp;</td></tr>
<tr><td class="fx-pad" style="padding:28px 40px 8px;">${logo}</td></tr>
<tr><td class="fx-pad" style="padding:20px 40px 8px;font-family:${FONT};">
<h1 class="fx-title" style="margin:0 0 16px;font-size:26px;line-height:34px;font-weight:800;color:${C.ink};letter-spacing:-0.3px;">${esc(content.title)}</h1>
${content.greeting ? `<p style="margin:0 0 16px;font-size:16px;line-height:26px;color:${C.ink};">${esc(content.greeting)}</p>` : ""}
${content.blocks.map((b) => blockHtml(b, E)).join("\n")}
</td></tr>
<tr><td class="fx-pad fx-foot" style="padding:20px 40px 28px;border-top:1px solid ${C.line};font-family:${FONT};">
<p style="margin:0 0 4px;font-size:13px;line-height:20px;font-weight:700;color:${C.muted};">${esc(brand.name)}</p>
${contact.length ? `<p style="margin:0 0 12px;font-size:12px;line-height:18px;color:${C.subtle};">${contact.map(esc).join(" &middot; ")}</p>` : ""}
${content.reason ? `<p style="margin:0;font-size:12px;line-height:18px;color:${C.subtle};">${esc(content.reason)}</p>` : ""}
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
<p class="fx-foot" style="margin:16px 0 0;font-size:11px;line-height:16px;color:${C.subtle};font-family:${FONT};">Sent with <a href="${FOWLEX_URL}" style="color:${C.subtle};text-decoration:underline;">Fowlex</a></p>
</td></tr>
</table>
${content.pixel ? `<img src="${safeHref(content.pixel)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;" />` : ""}
</body>
</html>`;
  const text = [
    content.title,
    "",
    ...(content.greeting ? [content.greeting, ""] : []),
    ...content.blocks.flatMap((b) => [blockText(b), ""]),
    "--",
    brand.name,
    ...contact,
    ...(content.reason ? ["", content.reason] : []),
    "",
    `Sent with Fowlex: ${FOWLEX_URL}`,
  ].join("\n");
  return { html, text };
}
