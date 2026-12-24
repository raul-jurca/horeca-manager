import { serializeJsonLd } from "@/lib/seo/json-ld";

/** schema.org structured data. Always serialised with `serializeJsonLd` (escapes `<`, `>`, `&`). */
export function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}
