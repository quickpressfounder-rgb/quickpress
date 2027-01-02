import { Star } from "lucide-react";

export interface ZomatoRatingBadgeProps {
  rating?: number | null | undefined;
  reviewsCount?: number | null | undefined;
  reviewsLabel?: string | null | undefined;
  isNewRating?: boolean | undefined;
  badgeTone?: "new" | "top_rated" | "good" | "average" | "poor" | string | undefined;
  ratingTier?: string | undefined;
  showCount?: boolean | undefined;
  size?: "sm" | "md" | undefined;
}

function resolveTone(
  rating: number,
  reviewsCount: number,
  isNewFlag?: boolean,
  explicitTone?: string,
): "new" | "top_rated" | "good" | "average" | "poor" {
  if (explicitTone === "new" || explicitTone === "top_rated" || explicitTone === "good" || explicitTone === "average" || explicitTone === "poor") {
    return explicitTone;
  }
  if (isNewFlag || (reviewsCount > 0 && reviewsCount < 5) || rating <= 0) {
    return "new";
  }
  if (rating >= 4.5) return "top_rated";
  if (rating >= 4.0) return "good";
  if (rating >= 3.0) return "average";
  return "poor";
}

const TONE_CLASS: Record<"new" | "top_rated" | "good" | "average" | "poor", string> = {
  top_rated: "bg-[#168039] text-primary-foreground border border-[#146c30]",
  good: "bg-[#24963F] text-primary-foreground border border-[#1f8035]",
  average: "bg-amber-600 text-primary-foreground border border-amber-700/30",
  poor: "bg-rose-600 text-primary-foreground border border-rose-700/30",
  new: "bg-muted text-muted-foreground border border-border",
};

export function ZomatoRatingBadge({
  rating = 0,
  reviewsCount,
  reviewsLabel,
  isNewRating,
  badgeTone,
  showCount = true,
  size = "sm",
}: ZomatoRatingBadgeProps) {
  const numRating = Number(rating || 0);
  const count = Number(reviewsCount ?? 0);
  const tone = resolveTone(numRating, count, isNewRating, badgeTone);

  const countText =
    reviewsLabel && reviewsLabel !== "0"
      ? reviewsLabel
      : count > 0
        ? count >= 1000
          ? `${(count / 1000).toFixed(1)}k`
          : String(count)
        : null;

  const pad = size === "md" ? "px-2.5 py-1 text-xs" : "px-2 py-0.5 text-xs";

  return (
    <span className="inline-flex shrink-0 items-center gap-1.5">
      <span
        className={`inline-flex items-center gap-1 rounded-lg font-extrabold tabular-nums shadow-2xs ${pad} ${TONE_CLASS[tone]}`}
      >
        <span>{tone === "new" ? "New" : numRating.toFixed(1)}</span>
        <Star className={`${size === "md" ? "size-3" : "size-2.5"} fill-current`} />
      </span>
      {showCount && countText && tone !== "new" ? (
        <span className="text-xs font-semibold text-muted-foreground tabular-nums">
          ({countText})
        </span>
      ) : null}
    </span>
  );
}

