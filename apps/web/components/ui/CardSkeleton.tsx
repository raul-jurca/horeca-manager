import { Card, type CardProps } from "./Card";
import { Skeleton } from "./Skeleton";

/** The placeholder of a `Card`: the same element, variant and padding, with a heading and text lines. */
export function CardSkeleton({
  variant = "panel",
  lines = 3,
  className,
}: {
  variant?: CardProps["variant"];
  /** Text lines under the heading line. */
  lines?: number;
  className?: string;
}) {
  return (
    <Card variant={variant} aria-hidden="true" className={className}>
      <Skeleton.Line text="heading" width={40} />
      <div className="mt-3 flex flex-col gap-1">
        {Array.from({ length: lines }, (_, i) => (
          <Skeleton.Line key={i} width={i === lines - 1 ? 60 : 100} />
        ))}
      </div>
    </Card>
  );
}
