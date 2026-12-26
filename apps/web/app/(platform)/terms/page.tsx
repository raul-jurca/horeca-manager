import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";
import { legalCopy, termsDocument } from "@/lib/copy/legal";
import { readLegalConfig } from "@/lib/legal/config";
import { siteUrl } from "@/lib/site-url";

const { termsTitle: title, termsDescription: description } = legalCopy.metadata;

// Static, like /privacy (spec 007 AC 23).
export function generateMetadata(): Metadata {
  const url = `${siteUrl()}/terms`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: "website" },
  };
}

export default function TermsPage() {
  return (
    <LegalPage
      doc={termsDocument(readLegalConfig())}
      other={{ href: "/privacy", label: legalCopy.privacyLink }}
    />
  );
}
