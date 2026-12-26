import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";
import { legalCopy, privacyDocument } from "@/lib/copy/legal";
import { readLegalConfig } from "@/lib/legal/config";
import { siteUrl } from "@/lib/site-url";

const { privacyTitle: title, privacyDescription: description } = legalCopy.metadata;

// A static page on the platform host (spec 007 AC 22): no request data, so it is prerendered and cached. The
// operator and the providers come from the environment at build time.
export function generateMetadata(): Metadata {
  const url = `${siteUrl()}/privacy`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: "website" },
  };
}

export default function PrivacyPage() {
  return (
    <LegalPage
      doc={privacyDocument(readLegalConfig())}
      other={{ href: "/terms", label: legalCopy.termsLink }}
    />
  );
}
