import Link from "next/link";
import { buttonClasses } from "@/components/ui";

// Nested in the POS layout's <main>, so this is a section, not another <main>.
export default function TableNotFound() {
  return (
    <section className="flex flex-col items-start gap-3 rounded-card border border-line bg-surface p-6">
      <h1 className="text-title font-semibold text-ink">Table not found</h1>
      <p className="text-body text-ink-muted">
        This table does not exist, or it belongs to another restaurant.
      </p>
      <Link href="../../" className={buttonClasses({ size: "md" })}>
        Back to the tables
      </Link>
    </section>
  );
}
