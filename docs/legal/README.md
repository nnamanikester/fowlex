# Legal documents

The Terms of Service and the Privacy Policy that fowlex.com shows at `/terms` and `/privacy`
(`src/lib/site/legal.ts`), Fowlex Farms Ltd's (RC 10042758).

**Drafts for a lawyer's review (plan step 0.4).** They were written in plain language from what
Fowlex really does; a lawyer must approve each before launch, and confirm whether Fowlex must
register with the NDPC.

Each file's first line is its version (`Version: 2026-12-15`), which must equal `TERMS_VERSION` or
`PRIVACY_VERSION` in `src/lib/legal.ts`: sign-up saves the versions someone agreed to
(`TermsAcceptance`), and the site refuses to build if they differ. Publishing new terms is a new
file version and a new constant, together, and owners are emailed before it applies.

The body is the help centre's Markdown (`src/lib/help/markdown.ts`): `##` headings, paragraphs,
lists, **bold** and links.
