import type { ReactNode } from "react";
import { CheckIcon } from "@/components/ui";

/**
 * The result line of a successful action. The live region is always rendered and only its content
 * changes, so screen readers announce the text when it appears. Icon plus text: never colour alone.
 */
export function SuccessNote({ children }: { children?: ReactNode }) {
  return (
    <div role="status">
      {children ? (
        <p className="flex items-start gap-2 rounded-field border border-success bg-success-soft p-3 text-body font-medium text-success-ink">
          <CheckIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>{children}</span>
        </p>
      ) : null}
    </div>
  );
}
