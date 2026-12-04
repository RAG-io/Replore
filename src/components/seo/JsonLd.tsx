/**
 * Renders JSON-LD in the server output.
 *
 * `<` is escaped so a repository name or description can never terminate the
 * script element early.
 */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
