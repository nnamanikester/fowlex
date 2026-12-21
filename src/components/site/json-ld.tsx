/**
 * Structured data for search engines, as JSON in the page (never run as script). Angle brackets are
 * escaped, so no text inside can close the tag.
 */
export function JsonLd({ data }: { data: object | null }) {
  if (!data) return null;
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
