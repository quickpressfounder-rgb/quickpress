import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  Bell,
  ChevronDown,
  ChevronRight,
  Clock,
  Crown,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  WifiOff,
  Wallet,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { onNotificationsChanged } from "@/api/customer/notifications-api";
import { reorder } from "@/api/customer/history-api";
import { getUnifiedStatusLabel } from "@/shared/types/order";

import { FloatingCartBar } from "@/components/cart/FloatingCartBar";
import { ZomatoRatingBadge } from "@/components/common/ZomatoRatingBadge";
import { BottomNav } from "@/components/home/BottomNav";
import { HomeSkeleton } from "@/components/home/HomeSkeleton";
import { useHomeData } from "@/hooks/useHomeData";
import { checkLocationAvailability } from "@/api/customer/services/partner-service";
import { DEFAULT_CATEGORIES } from "@/api/customer/services/home-service";
import { toast } from "sonner";
import {
  readRecentSearches,
  SEARCH_SCOPES as SEARCH_SCOPE_OPTIONS,
} from "@/api/customer/services/search-service";
import { fetchMembership, type Membership } from "@/api/customer/membership-api";
import { requestDeviceNotificationPermission } from "@/lib/notifications";


import defaultAvatar from "@/shared/assets/default-avatar.png";
import store1 from "@/shared/assets/store-1.jpg";
import store2 from "@/shared/assets/store-2.jpg";
import store3 from "@/shared/assets/store-3.jpg";
import { resolveCategoryServiceImage } from "@/shared/lib/service-image";

const PARTNER_FALLBACK_COVERS = [store1, store2, store3] as const;

function hasCustomPartnerImage(img?: string | null): boolean {
  if (!img) return false;
  return (
    img.startsWith("http://") ||
    img.startsWith("https://") ||
    img.startsWith("data:") ||
    img.startsWith("/uploads/") ||
    (img.startsWith("/") && !img.includes("store-1"))
  );
}

function resolvePartnerImage(img?: string | null, fallbackIndex = 0): string {
  if (img && hasCustomPartnerImage(img)) return img;
  if (img && img !== "store-1") {
    if (img === "store-2" || img.includes("store-2")) return store2;
    if (img === "store-3" || img.includes("store-3")) return store3;
  }
  return PARTNER_FALLBACK_COVERS[Math.abs(fallbackIndex) % PARTNER_FALLBACK_COVERS.length] ?? store1;
}
import { useAuthGuard } from "@/hooks/useAuthGuard";
import { getAeoGeoScripts } from "@/shared/seo/AeoGeoSchemas";

export const Route = createFileRoute("/home")({
  head: () => ({
    meta: [
      { title: "QuickPress Home — Book Laundry Pickup Near You" },
      {
        name: "description",
        content:
          "Book laundry pickup, dry cleaning and express delivery from premium partners near you. Track orders, claim offers and repeat past orders on QuickPress.",
      },
      { property: "og:title", content: "QuickPress Home — Book Laundry Pickup Near You" },
      {
        property: "og:description",
        content:
          "Book laundry pickup, dry cleaning and express delivery from premium partners near you.",
      },
    ],
    scripts: getAeoGeoScripts(),
  }),
  component: HomeScreen,
});



function HomeScreen() {
  useAuthGuard({ allowGuest: true });
  const navigate = useNavigate();
  const {
    sections,
    initialLoading,
    refreshing,
    online,
    failed,
    refresh,
    retry,
    setLocation,
  } = useHomeData();
  const [pull, setPull] = useState(0);
  const pullStart = useRef<number | null>(null);
  const [availability, setAvailability] = useState<{
    available: boolean;
    nearbyAreas: string[];
  } | null>(null);
  const [isCheckingAvailability, setIsCheckingAvailability] = useState(true);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [reordering, setReordering] = useState<string | null>(null);
  const [membership, setMembership] = useState<Membership | null>(null);

  const handleReorder = async (orderId: string) => {
    setReordering(orderId);
    try {
      await reorder(orderId);
      toast.success("Items added! Proceeding to checkout...");
      navigate({ to: "/checkout" });
    } catch {
      toast.error("Could not reorder. Please try again.");
    } finally {
      setReordering(null);
    }
  };

  useEffect(() => {
    void requestDeviceNotificationPermission();
    setRecentSearches(readRecentSearches());
    const token =
      typeof window !== "undefined"
        ? localStorage.getItem("qp_access_token") || sessionStorage.getItem("qp_access_token")
        : null;
    if (token) {
      void fetchMembership().then(setMembership).catch(() => { });
    }
  }, []);

  const profile = sections.profile.data;
  const location = sections.location.data;
  const categories = (sections.categories.data && sections.categories.data.length > 0)
    ? sections.categories.data
    : DEFAULT_CATEGORIES;
  const popular = sections.popular.data ?? [];
  const recentOrders = sections.recentOrders.data ?? [];
  const rawPartners = sections.partners.data ?? [];
  const isPartnerOnline = (partner: any): boolean => {
    const isOpen =
      partner.open === true ||
      partner.isOpen === true ||
      partner.status === "open" ||
      partner.status === "active";
    return isOpen && partner.acceptingNewOrders !== false && partner.status !== "closed";
  };

  const partners = useMemo(() => {
    const active = rawPartners.filter((partner: any) => {
      const isInactive =
        partner.status === "inactive" ||
        partner.status === "suspended" ||
        partner.status === "pending" ||
        partner.isActive === false;
      return !isInactive;
    });
    // Sort online stores first and offline stores below (Zomato style)
    return [...active].sort((a, b) => Number(isPartnerOnline(b)) - Number(isPartnerOnline(a)));
  }, [rawPartners]);

  useEffect(() => {
    if (!location) {
      setIsCheckingAvailability(false);
      return;
    }
    let alive = true;
    setIsCheckingAvailability(true);
    checkLocationAvailability(location)
      .then((res) => {
        if (alive) {
          setAvailability({
            available: Boolean(res.available),
            nearbyAreas: res.nearbyAreas || [],
          });
        }
      })
      .catch(() => {
        if (alive) setAvailability(null);
      })
      .finally(() => {
        if (alive) setIsCheckingAvailability(false);
      });
    return () => {
      alive = false;
    };
  }, [location?.city, location?.area, location?.latitude, location?.longitude]);

  const nearbyAreas = availability?.nearbyAreas ?? [];
  const isServicesUnavailable = useMemo(() => {
    // If active or registered partners are present, services are available
    if (partners.length > 0 || rawPartners.length > 0) return false;
    // Never redirect to /services-unavailable when offline or API failed to load
    if (!online || sections.partners.error || sections.categories.error) return false;
    // If availability API explicitly confirmed unavailability
    if (availability && availability.available === false) return true;
    // If availability API explicitly confirmed availability is true
    if (availability && availability.available === true) return false;
    // If both categories and partners settled cleanly with zero live records, show unavailable
    if (
      !sections.partners.loading &&
      !sections.categories.loading &&
      !isCheckingAvailability &&
      Boolean(location?.city) &&
      rawPartners.length === 0 &&
      (sections.categories.data ?? []).length === 0
    ) {
      return true;
    }
    return false;
  }, [
    partners.length,
    rawPartners.length,
    online,
    sections.partners.loading,
    sections.partners.error,
    sections.categories.loading,
    sections.categories.error,
    sections.categories.data,
    isCheckingAvailability,
    location?.city,
    availability,
  ]);

  // If services are unavailable for customer's location, route to dedicated /services-unavailable page
  useEffect(() => {
    if (isServicesUnavailable && location) {
      void navigate({
        to: "/services-unavailable" as any,
        search: {
          area: location.area || "",
          city: location.city || "",
          state: location.state || "",
          lat: location.latitude ? String(location.latitude) : undefined,
          lng: location.longitude ? String(location.longitude) : undefined,
        } as any,
        replace: true,
      });
    }
  }, [isServicesUnavailable, location, navigate]);

  const displayLocation = useMemo(() => {
    if (!location || !location.city) {
      return {
        primary: "Enable Location Access",
        secondary: "Tap to retry & detect your live GPS location",
        isPrompt: true,
      };
    }
    const area = (location.area || "").trim();
    const city = (location.city || "").trim();
    const state = (location.state || "").trim();
    const pin = (location.pincode || "").trim();
    const formatted = (location.formattedAddress || "").trim();
    const street = (location.street || "").trim();

    // 1. Primary Line: Specific Colony, Mohalla, or Landmark (e.g., "Nagla Baini", "Jail Road", "Soron Gate")
    let primary = "";
    if (area && area.toLowerCase() !== "current location" && area.toLowerCase() !== city.toLowerCase()) {
      primary = area;
    } else if (street && street.toLowerCase() !== city.toLowerCase()) {
      primary = street;
    } else if (formatted) {
      const parts = formatted.split(",").map((s) => s.trim()).filter(Boolean);
      const firstPart = parts[0];
      const secondPart = parts[1];
      if (firstPart && firstPart.toLowerCase() !== city.toLowerCase()) {
        primary = firstPart;
        if (secondPart && secondPart.toLowerCase() !== city.toLowerCase() && !secondPart.toLowerCase().includes("pradesh")) {
          primary = `${firstPart}, ${secondPart}`;
        }
      }
    }
    if (!primary) {
      primary = city || "Your Location";
    }

    // 2. Secondary Line: Detailed address, City, State, PIN (e.g., "Kasganj, Uttar Pradesh • PIN 207123")
    let secondary = "";
    if (formatted) {
      let rest = formatted;
      if (primary && rest.toLowerCase().startsWith(primary.toLowerCase())) {
        rest = rest.slice(primary.length).replace(/^[,\s-]+/, "").trim();
      }
      secondary = rest || [city, state, pin ? `PIN ${pin}` : ""].filter(Boolean).join(", ");
    } else {
      secondary = [city, state, pin ? `PIN ${pin}` : ""].filter(Boolean).join(", ");
    }

    return { primary, secondary, isPrompt: false };
  }, [location]);

  // Header badge stays live: the notifications screen broadcasts every
  // read/delete so the count updates without a home refetch.
  const [unreadOverride, setUnreadOverride] = useState<number | null>(null);
  useEffect(() => onNotificationsChanged(setUnreadOverride), []);
  const unreadNotifications = unreadOverride ?? sections.notifications.data ?? 0;

  const handleRefresh = useCallback(async () => {
    const token =
      typeof window !== "undefined"
        ? localStorage.getItem("qp_access_token") || sessionStorage.getItem("qp_access_token")
        : null;
    await Promise.all([
      refresh(),
      token
        ? fetchMembership({ forceRefresh: true }).then(setMembership).catch(() => { })
        : Promise.resolve(),
    ]);
    setPull(0);
  }, [refresh]);



  const onTouchStart = (event: React.TouchEvent) => {
    if (window.scrollY > 0) return;
    const touch = event.touches[0];
    if (!touch) return;
    pullStart.current = touch.clientY;
  };

  const onTouchMove = (event: React.TouchEvent) => {
    const touch = event.touches[0];
    if (pullStart.current === null || !touch) return;
    const delta = touch.clientY - pullStart.current;
    if (delta > 0) setPull(Math.min(delta * 0.4, 80));
  };

  const onTouchEnd = () => {
    if (pull > 55) void handleRefresh();
    else setPull(0);
    pullStart.current = null;
  };

  return (
    <main
      className="relative min-h-screen overflow-x-clip bg-white dark:bg-zinc-950 scroll-pb-44"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-20 flex justify-center transition-all duration-300"
        style={{ height: pull || (refreshing ? 56 : 0), opacity: pull || refreshing ? 1 : 0 }}
      >
        <span className="mt-3 flex size-9 items-center justify-center rounded-full bg-card text-brand-green-dark shadow-soft">
          {refreshing ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <RefreshCw className="size-4" style={{ transform: `rotate(${pull * 4}deg)` }} />
          )}
        </span>
      </div>

      <div
        className="relative mx-auto w-full max-w-md transition-transform duration-300"
        style={{ transform: `translateY(${pull}px)` }}
      >
        {initialLoading ? (
          <>
            <HomeSkeleton />
          </>
        ) : failed ? (
          <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-8 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <RefreshCw className="size-5" />
            </span>
            <p className="text-sm font-bold text-foreground">
              {online ? "We couldn't load your home screen" : "You're offline"}
            </p>
            <p className="text-xs text-muted-foreground">
              {online
                ? "Something went wrong on our side. Please try again."
                : "Check your internet connection and try again."}
            </p>
            <button
              type="button"
              onClick={() => void retry()}
              className="qpc-btn-primary h-11 px-6 text-sm"
            >
              Try again
            </button>
          </div>
        ) : (
          <div className="px-5 pb-[calc(11rem+env(safe-area-inset-bottom))] pt-[max(1.75rem,calc(env(safe-area-inset-top,0px)+0.75rem))] app-screen-safe">
            {!online ? (
              <div className="mb-4 flex items-center gap-2 rounded-2xl bg-muted px-3 py-2 text-xs font-semibold text-muted-foreground">
                <WifiOff className="size-3.5" />
                You're offline — showing your last saved home screen.
              </div>
            ) : null}

            {/* Header — GET /api/profile, GET /api/location */}
            <header className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <Link
                  to={displayLocation.isPrompt ? "/location" : "/location-search"}
                  data-press
                  className="group flex max-w-full items-start gap-2.5 rounded-2xl py-1 pl-1 pr-2 text-left transition-all duration-200"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-brand-green-dark group-hover:scale-105 transition-transform mt-0.5">
                    <MapPin className="size-4.5 stroke-[2.5]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-black text-foreground tracking-tight group-hover:text-brand-green-dark transition-colors">
                        {displayLocation.primary}
                      </span>
                      <ChevronDown className="size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground transition-colors stroke-[2.5]" />
                    </div>
                    <p className="truncate text-xs font-semibold text-muted-foreground leading-snug mt-0.5">
                      {displayLocation.secondary}
                    </p>
                  </div>
                </Link>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Link
                  to="/wallet"
                  aria-label="Wallet"
                  data-press
                  className="flex size-10 items-center justify-center rounded-full border border-border bg-muted text-foreground transition-all duration-300 hover:bg-accent"
                >
                  <Wallet className="size-5" />
                </Link>
                <Link
                  to="/notifications"
                  aria-label="Notifications"
                  data-press
                  className="relative flex size-10 items-center justify-center rounded-full border border-border bg-muted text-foreground transition-all duration-300 hover:bg-accent"
                >
                  <Bell className="size-5" />
                  {unreadNotifications > 0 ? (
                    <span className="absolute -right-1 -top-1 flex min-w-5 h-5 px-1 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                      {unreadNotifications}
                    </span>
                  ) : null}
                </Link>
                <Link
                  to="/profile"
                  aria-label="Profile"
                  data-press
                  className="flex size-10 items-center justify-center overflow-hidden rounded-full border border-border bg-muted text-foreground shadow-2xs transition-all duration-300 hover:border-primary/60"
                >
                  <img
                    src={defaultAvatar}
                    alt="Profile"
                    width={80}
                    height={80}
                    className="size-full object-cover"
                    loading="lazy"
                    decoding="async"
                  />
                </Link>
              </div>
            </header>

            {/* Primary Semantic H1 Title */}
            <h1 className="mt-4 text-xl font-bold tracking-tight text-foreground">
              {displayLocation.primary && !displayLocation.isPrompt
                ? `Laundry pickup in ${displayLocation.primary}`
                : "Book laundry pickup near you"}
            </h1>

            {!location ? (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 px-4 py-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <MapPin className="size-4 shrink-0 text-brand-green-dark animate-pulse" />
                  <p className="text-xs font-bold text-foreground truncate">
                    Enable GPS to see laundry services near you
                  </p>
                </div>
                <Link
                  to="/location"
                  data-press
                  className="qpc-btn-primary shrink-0 px-3 py-1.5"
                >
                  Allow GPS
                </Link>
              </div>
            ) : null}

            {isServicesUnavailable ? null : (
              <>
                {/* Search */}
                <section className="mt-3">
                  <Link
                    to="/search"
                    search={{ q: "", scope: "all" }}
                    data-press
                    className="card-soft flex w-full items-center gap-3 border border-border p-1.5 text-left transition-all duration-300 hover:border-foreground"
                  >
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                      <Search className="size-4" />
                    </span>
                    <span className="truncate pr-3 text-sm text-muted-foreground">
                      What would you like to clean today?
                    </span>
                  </Link>

                  <div className="stagger-children no-scrollbar mt-3 flex gap-2 overflow-x-auto">
                    {SEARCH_SCOPE_OPTIONS.map((scope) => (
                      <button
                        key={scope.id}
                        type="button"
                        onClick={() =>
                          void navigate({ to: "/search", search: { q: "", scope: scope.id } })
                        }
                        className="qpc-btn-chip"
                      >
                        {scope.label}
                      </button>
                    ))}
                  </div>

                  <div
                    className="no-scrollbar mt-2 flex items-center gap-2 overflow-x-auto"
                    hidden={recentSearches.length === 0}
                  >
                    <span className="flex shrink-0 items-center gap-1 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                      <Clock className="size-3.5" /> Recent
                    </span>
                    {recentSearches.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() =>
                          void navigate({ to: "/search", search: { q: term, scope: "all" } })
                        }
                        className="qpc-btn-chip"
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                </section>

                {/* Categories — GET /api/categories */}
                <section id="services" className="mt-8 scroll-mt-24">
                  <SectionHeading
                    title="Services"
                    action="View all"
                    to="/services/$serviceId"
                    params={{ serviceId: categories[0]?.id ?? "wash-fold" }}
                  />
                  {categories.length === 0 && (
                    <SectionStatus
                      error={sections.categories.error}
                      empty={!sections.categories.loading && (sections.categories.data?.length ?? 0) === 0}
                      emptyLabel="No services available in your area yet."
                      onRetry={() => void retry()}
                    />
                  )}
                  <div className="stagger-children mt-4 grid grid-cols-3 gap-3">
                    {categories.map((category, index) => (
                      <Link
                        key={`${category.id}-${index}`}
                        to="/services/$serviceId"
                        params={{ serviceId: category.id }}
                        data-press
                        className="group card-soft flex flex-col items-center gap-2 border border-border/80 bg-card p-3 text-center transition-all duration-300 hover:border-foreground hover:shadow-md"
                      >
                        <div className="relative flex size-16 items-center justify-center overflow-hidden rounded-2xl border border-border/40 bg-muted/40 shadow-sm transition-transform duration-300 group-hover:scale-105">
                          <img
                            src={resolveCategoryServiceImage(category.title, category.image)}
                            alt={category.title}
                            loading="lazy"
                            width={512}
                            height={512}
                            className="size-full object-cover transition-transform duration-500 group-hover:scale-110"
                            decoding="async"
                          />
                        </div>
                        <span className="text-xs font-black leading-tight tracking-tight text-foreground transition-colors line-clamp-2 flex items-center justify-center">
                          {category.title}
                        </span>
                        <span className="text-xs font-medium leading-snug text-muted-foreground line-clamp-2">
                          {category.description}
                        </span>
                      </Link>
                    ))}
                  </div>
                </section>

                {/* Popular services — GET /api/services (popular) */}
                <section className="mt-8">
                  <SectionHeading
                    title="Popular services"
                    action="View all"
                    to="/services/$serviceId"
                    params={{ serviceId: popular[0]?.categoryId ?? categories[0]?.id ?? "wash-fold" }}
                  />
                  <SectionStatus
                    error={sections.popular.error}
                    empty={!sections.popular.loading && (sections.popular.data?.length ?? 0) === 0}
                    emptyLabel="No services available right now."
                    onRetry={() => void retry()}
                  />
                  <div className="relative mt-4">
                    <div className="stagger-children no-scrollbar -mx-5 flex gap-3 overflow-x-auto px-5 pb-1 snap-x snap-mandatory scroll-pl-5">
                      {popular.map((service, index) => {
                        const targetPartnerId =
                          (service as any).partnerId ||
                          (partners && partners.length > 0 && partners[0] ? partners[0].id : null);
                        const linkProps = targetPartnerId
                          ? ({
                              to: "/partner/$partnerId",
                              params: { partnerId: targetPartnerId },
                              search: {
                                highlightService: service.id || service.title,
                                category: service.categoryName || undefined,
                              },
                            } as const)
                          : ({
                              to: "/services/$serviceId",
                              params: { serviceId: service.categoryId ?? service.id },
                            } as const);
                        return (
                          <Link
                            key={`${service.id}-${index}`}
                            {...linkProps}
                            data-press
                            className="group card-soft w-44 sm:w-48 shrink-0 snap-start border border-border/80 bg-card p-3.5 text-left transition-all duration-300 hover:border-foreground hover:shadow-md"
                          >
                            <div className="flex items-start gap-3">
                              <div className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-border/40 bg-muted/40 shadow-sm transition-transform duration-300 group-hover:scale-105">
                                <img
                                  src={resolveCategoryServiceImage(service.title, service.image, service.categoryName)}
                                  alt={service.title}
                                  width={256}
                                  height={256}
                                  loading="lazy"
                                  decoding="async"
                                  className="size-full object-cover transition-transform duration-500 group-hover:scale-110"
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-black text-foreground transition-colors">
                                  {service.title}
                                </p>
                                {service.categoryName ? (
                                  <p className="mt-0.5 truncate text-xs font-semibold text-brand-green-dark">
                                    {service.categoryName}
                                  </p>
                                ) : null}
                                <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted-foreground">
                                  {service.description ?? service.unit}
                                </p>
                              </div>
                            </div>
                            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-bold text-foreground">
                                ₹{service.finalPrice ?? service.basePrice ?? service.price}
                              </span>
                              {service.discountLabel ? (
                                <>
                                  <span className="text-xs text-muted-foreground line-through">
                                    ₹{service.basePrice ?? service.price}
                                  </span>
                                  <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-bold text-brand-green-dark">
                                    {service.discountLabel}
                                  </span>
                                </>
                              ) : null}
                            </div>
                            <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                              <span className="flex items-center gap-1">
                                <Clock className="size-3.5" /> {service.processingTime ?? "24 hrs"}
                              </span>
                              <span className="size-1 rounded-full bg-border" />
                              <span>{service.partnerCount ?? 0} partners</span>
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                    {popular.length > 2 ? (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 -right-5 w-10 bg-gradient-to-l from-white via-white/75 to-transparent dark:from-zinc-950 dark:via-zinc-950/75"
                      />
                    ) : null}
                  </div>
                </section>

                {/* Nearby partners — GET /api/partners/nearby */}
                <section className="mt-8">
                  <SectionHeading
                    title="Laundry partners near you"
                    action="View all"
                    to="/search"
                    search={{ q: "", scope: "partners" }}
                  />
                  <SectionStatus
                    error={sections.partners.error}
                    empty={!sections.partners.loading && partners.length === 0}
                    emptyLabel="No active laundry partners available near this location right now."
                    onRetry={() => void retry()}
                  />
                  <div className="stagger-children mt-4 space-y-4">
                    {(() => {
                      let fallbackBannerIdx = 0;
                      return partners.map((partner, index) => {
                        const onlinePartner = isPartnerOnline(partner);
                        const rawCover = partner.cover ?? partner.banner ?? partner.bannerUrl ?? partner.image ?? partner.logo;
                        const coverIdx = hasCustomPartnerImage(rawCover) ? 0 : fallbackBannerIdx++;
                        const bannerSrc = resolvePartnerImage(rawCover, coverIdx);
                        const rawLogo = partner.logo ?? partner.logoUrl ?? partner.image;
                        const logoSrc = resolvePartnerImage(rawLogo, coverIdx + 1);
                        return (
                          <Link
                            key={`${partner.id}-${index}`}
                            to="/partner/$partnerId"
                            params={{ partnerId: partner.id }}
                            search={{ highlightService: undefined }}
                            data-press
                            className={`card-soft block w-full overflow-hidden rounded-2xl border border-border/80 bg-card text-left transition-all duration-300 hover:border-primary/50 hover:shadow-md ${
                              onlinePartner ? "" : "opacity-80"
                            }`}
                          >
                            {/* Full-width Shop Cover Banner + Floating Shop Photo */}
                            <div className="relative h-32 w-full overflow-hidden bg-muted">
                              <img
                                src={bannerSrc}
                                alt={`${partner.name} banner`}
                                width={800}
                                height={420}
                                loading="lazy"
                                decoding="async"
                                className={`size-full object-cover transition-all ${
                                  onlinePartner ? "" : "grayscale saturate-0 brightness-95"
                                }`}
                              />
                              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />
                              <div className="absolute bottom-2.5 right-2.5 size-11 overflow-hidden rounded-xl border-2 border-white bg-card shadow-md">
                                <img
                                  src={logoSrc}
                                  alt={`${partner.name} logo`}
                                  width={96}
                                  height={96}
                                  loading="lazy"
                                  decoding="async"
                                  className={`size-full object-cover transition-all ${
                                    onlinePartner ? "" : "grayscale saturate-0"
                                  }`}
                                />
                              </div>
                            </div>

                            <div className="p-3.5">
                              <div className="flex items-start justify-between gap-2">
                                <p className="truncate text-sm font-black tracking-tight text-foreground">
                                  {partner.name}
                                </p>
                                <ZomatoRatingBadge
                                  rating={partner.rating}
                                  reviewsCount={partner.reviewsCount}
                                  reviewsLabel={partner.reviews}
                                  isNewRating={partner.isNewRating}
                                  badgeTone={partner.badgeTone}
                                />
                              </div>

                              <p className="mt-0.5 truncate text-xs font-medium text-muted-foreground">
                                {partner.services && partner.services.length > 0
                                  ? partner.services.slice(0, 3).join(" · ")
                                  : partner.distanceKm > 0
                                    ? `${partner.distanceKm} km away`
                                    : partner.area || partner.city || "Nearby store"}
                              </p>

                              <div className="mt-2.5 flex items-center gap-3 text-xs font-medium text-muted-foreground">
                                <span className="flex items-center gap-1">
                                  <Clock className="size-3.5 text-brand-green-dark" />{" "}
                                  {partner.pickupTime ?? partner.eta ?? "30 min"}
                                </span>
                                <span className="size-1 rounded-full bg-border" />
                                <span className="font-bold text-foreground">
                                  Starts ₹{partner.minPrice}
                                </span>
                                <ArrowRight className="ml-auto size-4 text-muted-foreground" />
                              </div>
                              {partner.gstRegistrationType === "regular" ? (
                                <span className="mt-2 inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-800">
                                  Prices excl. 18% GST
                                </span>
                              ) : null}
                            </div>
                          </Link>
                        );
                      });
                    })()}
                  </div>
                </section>

                {/* Active Member Status Banner (Only visible if user has an active membership plan) */}
                {membership?.active && membership.planId !== "free" ? (
                  <section className="mt-8">
                    <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-5 text-foreground shadow-xs transition-shadow hover:shadow-sm">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="flex size-9 items-center justify-center rounded-xl bg-muted text-foreground border border-border">
                            <Crown className="size-4.5" />
                          </span>
                          <div>
                            <p className="text-sm font-black tracking-tight text-foreground flex items-center gap-1.5">
                              {membership.planName} VIP Member
                            </p>
                            <p className="text-xs font-medium text-muted-foreground">
                              {membership.remainingDays} days remaining · Expires {membership.expiresLabel}
                            </p>
                          </div>
                        </div>
                        <span className="rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-black uppercase tracking-wider text-brand-green-dark">
                          Active VIP
                        </span>
                      </div>

                      <div className="mt-3.5 grid grid-cols-2 gap-2 border-t border-border pt-3 text-xs">
                        <div className="flex items-center gap-2.5 rounded-xl bg-muted/60 border border-border p-3">
                          <span className="size-2 rounded-full bg-primary" />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Orders Balance</p>
                            <p className="truncate text-xs font-black text-foreground">
                              {membership.quota.remainingOrders > 0
                                ? `${membership.quota.remainingOrders} / ${membership.quota.totalOrders} left`
                                : "Unlimited Free"}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5 rounded-xl bg-muted/60 border border-border p-3">
                          <span className="size-2 rounded-full bg-primary" />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Weight Quota</p>
                            <p className="truncate text-xs font-black text-foreground">
                              {membership.quota.remainingWeightKg > 0
                                ? `${membership.quota.remainingWeightKg} kg left`
                                : "100% Covered"}
                            </p>
                          </div>
                        </div>
                      </div>

                      {membership.quota.totalSavings > 0 ? (
                        <div className="mt-2.5 flex items-center justify-between rounded-xl bg-muted/60 border border-border px-3.5 py-2 text-xs">
                          <span className="text-xs font-bold text-muted-foreground">
                            Total Member Savings:
                          </span>
                          <span className="font-black text-foreground">
                            ₹{membership.quota.totalSavings.toLocaleString("en-IN")} saved
                          </span>
                        </div>
                      ) : null}

                      <Link
                        to="/membership"
                        data-press
                        className="qpc-btn-primary mt-3.5 h-11 w-full"
                      >
                        <span>Manage Plan &amp; View Orders</span>
                        <ArrowRight className="size-3.5" />
                      </Link>
                    </div>
                  </section>
                ) : null}

                {/* Recent orders — GET /api/orders/recent */}
                <section className="mt-8" suppressHydrationWarning>
                  <SectionHeading
                    title="Recent orders"
                    action="View all"
                    to="/history"
                  />
                  <SectionStatus
                    error={sections.recentOrders.error}
                    empty={!sections.recentOrders.loading && (sections.recentOrders.data?.length ?? 0) === 0}
                    emptyLabel="You have no orders yet."
                    onRetry={() => void retry()}
                  />
                  <div className="stagger-children mt-4 space-y-3" suppressHydrationWarning>
                    {recentOrders.slice(0, 3).map((order, index) => {
                      const targetId = order.id || order.reference;
                      const statusLower = String(order.status || "").toLowerCase();
                      const isDelivered = statusLower.includes("delivered") || statusLower.includes("completed");
                      const isCancelledOrFailed = statusLower.includes("cancel") || statusLower.includes("fail");
                      const isOutForDelivery = statusLower.includes("out for delivery");
                      const isWashing = statusLower.includes("wash") || statusLower.includes("clean") || statusLower.includes("press");
                      return (
                        <div
                          key={`${order.id}-${index}`}
                          className="card-soft border border-border p-4 transition-all hover:border-primary/50"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <Link
                                to="/track/$orderId"
                                params={{ orderId: targetId }}
                                className="text-sm font-bold text-foreground hover:underline"
                              >
                                {order.title}
                              </Link>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {order.reference} · {order.items}
                              </p>
                              <p className="mt-0.5 text-xs text-muted-foreground">{order.placed}</p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${
                                isDelivered
                                  ? "bg-emerald-50 text-brand-green-dark border border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-800"
                                  : isCancelledOrFailed
                                    ? "bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-800"
                                    : isOutForDelivery
                                      ? "bg-purple-50 text-purple-700 border border-purple-200 dark:bg-purple-950/40 dark:border-purple-800"
                                      : isWashing
                                        ? "bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/40 dark:border-blue-800"
                                        : "bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:border-amber-800"
                              }`}
                            >
                              {getUnifiedStatusLabel(order.status, (order as any).canonicalStatus, (order as any).statusLabel)}
                            </span>
                          </div>
                          <div className="mt-4 flex items-center gap-2">
                            <span className="mr-auto text-sm font-bold text-foreground">
                              ₹{order.total}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleReorder(targetId)}
                              disabled={reordering === targetId}
                              className="qpc-btn-secondary"
                            >
                              {reordering === targetId ? "Reordering..." : "Repeat order"}
                            </button>
                            {isCancelledOrFailed || isDelivered ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void navigate({
                                    to: "/track/$orderId",
                                    params: { orderId: targetId },
                                  })
                                }
                                className="qpc-btn-secondary"
                              >
                                View details
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  void navigate({
                                    to: "/track/$orderId",
                                    params: { orderId: targetId },
                                  })
                                }
                                className="qpc-btn-primary"
                              >
                                Track order
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {recentOrders.length > 0 ? (
                      <Link
                        to="/history"
                        data-press
                        className="qpc-btn-secondary w-full py-3 font-bold"
                      >
                        <span>View all orders</span>
                        <ChevronRight className="size-3.5 text-muted-foreground" />
                      </Link>
                    ) : null}
                  </div>
                </section>

                {/* Brand watermark footer (Pure White Background) */}
                <section className="mt-12 -mx-4 select-none bg-white dark:bg-zinc-950 px-5 pb-10 pt-10 opacity-45">
                  <h2 className="text-[2.6rem] font-black leading-[0.95] tracking-tight text-muted-foreground">
                    India&rsquo;s freshest
                    <br />
                    laundry app
                  </h2>
                  <div className="mt-8 h-px w-full bg-border" />
                  <p className="mt-6 text-3xl font-black tracking-tight text-muted-foreground">
                    QuickPress
                  </p>
                  <p className="mt-6 text-xs font-medium tracking-wide text-muted-foreground">
                    Made In India · Crafted by Uttar Pradesh
                  </p>
                </section>
              </>
            )}
          </div>
        )}
      </div>

      <FloatingCartBar />
      <BottomNav active="home" />
    </main>
  );
}

/**
 * Inline status line for a single Home section: renders the section's error
 * with a retry affordance, or an empty-state message. Never blanks the screen.
 */
function SectionStatus({
  error,
  empty,
  emptyLabel,
  onRetry,
}: {
  error?: string | null;
  empty?: boolean;
  emptyLabel?: string;
  onRetry?: () => void;
}) {
  if (error) {
    return (
      <div className="mt-3 flex items-center gap-2 rounded-2xl bg-muted px-3 py-2.5 text-xs text-muted-foreground">
        <span className="truncate">{error}</span>
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="qpc-btn-chip ml-auto"
          >
            Retry
          </button>
        ) : null}
      </div>
    );
  }
  if (empty) {
    return (
      <p className="mt-3 rounded-2xl bg-muted px-3 py-2.5 text-xs text-muted-foreground">
        {emptyLabel ?? "Nothing here yet."}
      </p>
    );
  }
  return null;
}

function SectionHeading({
  title,
  action,
  to,
  params,
  search,
  onAction,
}: {
  title: string;
  action?: string;
  to?: string;
  params?: Record<string, string>;
  search?: Record<string, unknown>;
  onAction?: () => void;
}) {
  return (
    <div className="flex items-end justify-between gap-3">
      <h2 className="text-base font-bold tracking-tight text-foreground">{title}</h2>
      {action && to ? (
        <Link
          to={to as any}
          params={params as any}
          search={search as any}
          className="text-xs font-semibold text-brand-green-dark transition-opacity hover:underline"
        >
          {action}
        </Link>
      ) : action && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="qpc-btn-chip"
        >
          {action}
        </button>
      ) : null}
    </div>
  );
}

