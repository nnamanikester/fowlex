# Help and support

The help centre's guides, search and "How this works" links, and how people contact Fowlex's support.

The help centre (`/help`, every signed-in role but customers) is short guides in Markdown, written and
published by Fowlex's staff in the console (Help, `help.edit`), so a fix needs no release.

- Guides (`src/models/help-article.ts`) are Fowlex's, outside the tenant guard like plans: slug,
  title, one line, a topic from `HELP_CATEGORIES`, the body, search words, the screens it explains
  (`HELP_SCREENS`, `src/lib/help/catalog.ts`), who it's for (`roles`, empty is everyone), order,
  draft or published. Every change goes through `adminAction` (`src/lib/help/admin.ts`); only
  drafts are deleted. The app reads them fresh on each request (never cached), so an edit shows at once.
- The Markdown (`src/lib/help/markdown.ts`) is parsed to a tree and drawn with React: no HTML ever
  reaches the page, and links and pictures are https or paths in the app only. Pictures upload to
  Blob under `help/` (`storeHelpImage`), served from `/api/help/images/<id>`; the seeded guides'
  screenshots are committed in `public/help/shots/`.
- Search (`src/lib/help/search.ts`) is in memory over the published guides: typos, plurals,
  farmers' words (`SYNONYMS`: bags → feed, drugs → medicine), title and keywords above the body.
- The first guides are seeded by migration `2026-12-28-help-guides` (`src/lib/help/seed-guides.ts`),
  insert-if-missing by slug: a guide staff changed is never overwritten. A new guide is written in
  the console, not seeded.
- "Was this helpful?" is one answer per account (`HelpVote`), counted on the guide.
- "How this works" (`HelpLink`, `src/components/help/help-link.tsx`): `PageHeader help="/path"` and
  `Sheet help={<HelpLink screen="sheet:…" />}` open the screen's guide in a sheet without leaving it.
  Which guide is the first published one listing that screen in `pages`, for the person's role
  (`screenGuides`, `src/lib/help/screens.ts`, from `/api/help/screens`, asked once a session); no
  guide, no link. A new main page gets its `help` and a guide that lists it (a test walks the nav).
- Contacting support: the header's Help menu (and Contact Fowlex in the account menu) offers
  WhatsApp (wa.me, naming the business) and email when set (`PlatformSettings.supportWhatsapp`,
  `supportEmail`, console Settings, `support.reply`), and "Send us a message" (`/help/contact`). A
  message is a `SupportRequest` (`src/models/support-request.ts`, the business's, deleted with its
  data, not in its audit log) with the account, business, role, plan, page (`?from=`), app version
  and browser attached; five an hour per person; an email receipt, and a copy to the support email.
- Staff answer in the console's Support inbox (`support.reply`, `src/lib/help/support-admin.ts`):
  open first, a reply is kept in the thread and emailed from Fowlex (`sendFowlexTemplate`), plus
  status, who's on it and private notes, all through `adminAction`. The person reads the thread at
  `/help/messages`.
