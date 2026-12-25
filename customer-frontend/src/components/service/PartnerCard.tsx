import { BadgeCheck, Clock, MapPin, Tag, Truck } from "lucide-react";
import { memo } from "react";

import type { ListingPartner } from "@/api/customer/service-listing-api";
import { ZomatoRatingBadge } from "@/components/common/ZomatoRatingBadge";
import store1 from "@/shared/assets/store-1.jpg";

type Props = {
  partner: ListingPartner;
  onOpen: (id: string) => void;
};

function resolveImageSrc(src: string | null | undefined): string | null {
  if (!src) return null;
  return src.startsWith("http") || src.startsWith("data:") || src.startsWith("/") ? src : null;
}

/**
 * Zomato-style partner card with top storefront banner, overlay badges,
 * live rating badge, operational metrics, and pricing footer.
 */
export const PartnerCard = memo(function PartnerCard({ partner, onOpen }: Props) {
  const coverSrc = resolveImageSrc(partner.cover) ?? resolveImageSrc(partner.image) ?? store1;
  const logoSrc = resolveImageSrc(partner.logo);
  const isOnline =
    partner.open === true &&
    partner.status !== "closed" &&
    partner.acceptingNewOrders !== false;

  return (
    <button
      type="button"
      onClick={() => onOpen(partner.id)}
      className={`contain-render card-soft ripple animate-pop w-full overflow-hidden border border-border text-left transition-all duration-300 hover:border-primary/60 active:scale-[0.99] ${
        isOnline ? "" : "opacity-80"
      }`}
    >
      <div className="relative h-36 w-full overflow-hidden bg-gradient-to-br from-primary/20 via-card to-muted">
        <img
          src={coverSrc}
          alt={`${partner.name} store`}
          width={800}
          height={480}
          loading="lazy"
          decoding="async"
          className={`h-full w-full object-cover transition-all ${
            isOnline ? "" : "grayscale saturate-0 brightness-95"
          }`}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-brand-dark/70 via-brand-dark/10 to-transparent" />
        {partner.offerLabel ? (
          <span
            className={`absolute bottom-3 left-3 flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold shadow-cta ${
              isOnline
                ? "bg-primary text-primary-foreground"
                : "bg-zinc-700 text-zinc-100"
            }`}
          >
            <Tag className="size-3" /> {partner.offerLabel}
          </span>
        ) : null}
        {logoSrc ? (
          <img
            src={logoSrc}
            alt={`${partner.name} logo`}
            width={96}
            height={96}
            loading="lazy"
            decoding="async"
            className={`absolute bottom-3 right-3 size-11 rounded-2xl border-2 border-card object-cover shadow-cta bg-card transition-all ${
              isOnline ? "" : "grayscale saturate-0"
            }`}
          />
        ) : null}
      </div>

      <div className="p-3.5">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 truncate text-sm font-bold leading-tight text-foreground">
              {partner.name}
              {partner.verified ? (
                <BadgeCheck className="size-3.5 shrink-0 text-brand-green" />
              ) : null}
            </p>
            {(partner as any)?.franchiseNocVerified && (partner as any)?.parentBrandName ? (
              <p className="mt-0.5 truncate text-[10.5px] font-semibold text-emerald-700">
                Authorized {(partner as any).parentBrandName} Store
              </p>
            ) : null}
            <p className="mt-1 truncate text-[11px] text-muted-foreground">
              {partner.services.slice(0, 3).join(" · ") || "Laundry & Dry Clean"}
            </p>
          </div>
          <ZomatoRatingBadge
            rating={partner.rating}
            reviewsCount={partner.reviewsCount}
            reviewsLabel={partner.reviews}
            isNewRating={partner.isNewRating}
            badgeTone={partner.badgeTone}
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <Truck className="size-3 text-primary" /> Pickup {partner.pickupTime}
          </span>
          <span className="flex items-center gap-1">
            <Clock className="size-3 text-secondary" /> Delivery {partner.deliveryTime}
          </span>
          <span className="flex items-center gap-1">
            <MapPin className="size-3 text-muted-foreground" /> {partner.distanceKm > 0 ? `${partner.distanceKm} km` : "Nearby"}
          </span>
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-dashed border-border pt-2.5 text-[11px]">
          <span className="text-muted-foreground">
            Starts at <span className="font-bold text-foreground">₹{partner.minPrice}</span>
          </span>
          <span className="text-muted-foreground">
            <span className="font-bold text-foreground">{partner.servicesCount}</span> services
          </span>
          <span className="text-muted-foreground">
            Min order <span className="font-bold text-foreground">₹{partner.minOrderValue}</span>
          </span>
        </div>
        {partner.gstRegistrationType === "regular" ? (
          <div className="mt-2">
            <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
              Prices excl. 18% GST
            </span>
          </div>
        ) : null}
      </div>
    </button>
  );
});
