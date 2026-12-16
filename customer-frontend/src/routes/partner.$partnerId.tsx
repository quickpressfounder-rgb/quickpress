import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Heart,
  Leaf,
  MapPin,
  Minus,
  Package,
  Plus,
  Search,
  Share2,
  Sparkles,
  Star,
  Store,
  Truck,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { PartnerDetailSkeleton } from "@/components/partner/PartnerDetailSkeleton";
import { FloatingCartBar } from "@/components/cart/FloatingCartBar";
import { ZomatoRatingBadge } from "@/components/common/ZomatoRatingBadge";
import { CartPopup } from "@/components/cart/CartPopup";
import { useCart } from "@/hooks/useCart";
import { toast } from "sonner";
import { fetchFavouritePartners, toggleFavouritePartner } from "@/api/customer/favourites-api";
import { DEFAULT_CATEGORIES } from "@/api/customer/services/category-service";
import {
  fetchPartnerDetail,
  invalidatePartnerDetail,
  postPartnerCart,
  type GalleryImage,
  type PartnerDetailData,
  type PartnerService,
} from "@/api/customer/partner-api";
import { readStaleScopedCache } from "@/api/customer/api/cache";
import { onRealtimeEvent } from "@/api/core/socket-client";

import { resolveCategoryServiceImage } from "@/shared/lib/service-image";

import store1 from "@/shared/assets/store-1.jpg";
import store2 from "@/shared/assets/store-2.jpg";
import store3 from "@/shared/assets/store-3.jpg";

function resolvePartnerCover(cover?: string | null): string {
  if (!cover) return store1;
  if (cover.startsWith("http://") || cover.startsWith("https://") || cover.startsWith("data:") || cover.startsWith("/uploads/")) return cover;
  if (cover === "store-1" || cover.includes("store-1")) return store1;
  if (cover === "store-2" || cover.includes("store-2")) return store2;
  if (cover === "store-3" || cover.includes("store-3")) return store3;
  if (cover.startsWith("/")) return cover;
  return store1;
}

function resolvePartnerLogo(logo?: string | null): string {
  if (!logo) return store1;
  if (logo.startsWith("http://") || logo.startsWith("https://") || logo.startsWith("data:") || logo.startsWith("/uploads/")) return logo;
  if (logo === "store-1" || logo.includes("store-1")) return store1;
  if (logo === "store-2" || logo.includes("store-2")) return store2;
  if (logo === "store-3" || logo.includes("store-3")) return store3;
  if (logo.startsWith("/")) return logo;
  return store1;
}

function getAvatarGradient(name?: string): string {
  const gradients = [
    "from-emerald-500 to-teal-600 text-white shadow-emerald-500/20",
    "from-blue-500 to-indigo-600 text-white shadow-blue-500/20",
    "from-purple-500 to-pink-600 text-white shadow-purple-500/20",
    "from-amber-500 to-orange-600 text-white shadow-amber-500/20",
    "from-rose-500 to-red-600 text-white shadow-rose-500/20",
    "from-cyan-500 to-blue-600 text-white shadow-cyan-500/20",
    "from-teal-500 to-emerald-600 text-white shadow-teal-500/20",
    "from-violet-500 to-indigo-600 text-white shadow-violet-500/20",
  ];
  let hash = 0;
  const str = (name || "Customer").trim();
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return gradients[Math.abs(hash) % gradients.length] || gradients[0]!;
}

function formatReviewTimeAgo(dateInput?: string | null): string {
  if (!dateInput) return "Just now";
  const trimmed = String(dateInput).trim();
  if (!trimmed || trimmed === "Recently") return "Just now";
  if (trimmed.toLowerCase().includes("ago") || trimmed.toLowerCase() === "just now") {
    return trimmed;
  }

  // Parse ISO date or YYYY-MM-DD
  const parsed = new Date(trimmed.includes("T") ? trimmed : `${trimmed}T12:00:00Z`);
  if (isNaN(parsed.getTime())) {
    return trimmed;
  }

  const now = new Date();
  const diffMs = now.getTime() - parsed.getTime();

  if (diffMs < 45 * 1000) {
    return "Just now";
  }

  const diffMin = Math.floor(diffMs / (60 * 1000));
  if (diffMin < 60) {
    return `${diffMin} min${diffMin === 1 ? "" : "s"} ago`;
  }

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return `${diffHours} hr${diffHours === 1 ? "" : "s"} ago`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) {
    return "Yesterday";
  }
  if (diffDays < 7) {
    return `${diffDays} days ago`;
  }

  const diffWeeks = Math.floor(diffDays / 7);
  if (diffWeeks < 4) {
    return `${diffWeeks} week${diffWeeks === 1 ? "" : "s"} ago`;
  }

  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) {
    return `${diffMonths} month${diffMonths === 1 ? "" : "s"} ago`;
  }

  const diffYears = Math.floor(diffDays / 365);
  return `${diffYears} year${diffYears === 1 ? "" : "s"} ago`;
}

export const Route = createFileRoute("/partner/$partnerId")({
  validateSearch: (search: Record<string, unknown>): { highlightService?: string | undefined; category?: string | undefined } => ({
    highlightService: typeof search["highlightService"] === "string" ? String(search["highlightService"]) : undefined,
    category: typeof search["category"] === "string" ? String(search["category"]) : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Partner Store — QuickPress Laundry Services & Pricing" },
      {
        name: "description",
        content:
          "Browse services, pricing, reviews and photos of your nearby QuickPress laundry partner. Add wash & fold, dry cleaning or bag & leather cleaning straight to your cart.",
      },
      { property: "og:title", content: "Partner Store — QuickPress Laundry Services" },
      {
        property: "og:description",
        content:
          "Services, pricing, reviews and photos of your nearby QuickPress laundry partner with doorstep pickup.",
      },
    ],
  }),
  component: PartnerDetailScreen,
});

const FEATURE_ICONS: Record<string, LucideIcon> = {
  truck: Truck,
  clock: Clock,
  zap: Zap,
  leaf: Leaf,
  package: Package,
  "map-pin": MapPin,
};

const SERVICE_PROCESS = [
  {
    title: "Schedule pickup",
    detail: "Pick a slot — our partner rider collects your clothes from your doorstep.",
  },
  {
    title: "Sorting & inspection",
    detail: "Items are counted, tagged and checked for stains or delicate fabrics.",
  },
  {
    title: "Cleaning & finishing",
    detail: "Fabric-safe wash or dry clean, followed by drying, pressing and folding.",
  },
  {
    title: "Quality check & packing",
    detail: "Every item is re-checked and packed in a sealed, hygienic cover.",
  },
  {
    title: "Doorstep delivery",
    detail: "Fresh laundry delivered back to you within the promised time slot.",
  },
];

function PartnerDetailScreen() {
  const navigate = useNavigate();
  const { partnerId } = Route.useParams();
  const search = Route.useSearch();
  const highlightService = search.highlightService;
  const requestedCategory = search.category;
  const cart = useCart();
  const [data, setData] = useState<PartnerDetailData | null>(() => {
    return readStaleScopedCache<PartnerDetailData>("partner-detail", partnerId);
  });
  const [activeCategory, setActiveCategory] = useState<string>("All");
  const [menuQuery, setMenuQuery] = useState<string>("");
  const [showWeeklyHours, setShowWeeklyHours] = useState<boolean>(false);
  const [scrolledPastHero, setScrolledPastHero] = useState<boolean>(false);
  const reviewsRef = useRef<HTMLDivElement | null>(null);
  const categoryInitRef = useRef<string | undefined>(undefined);
  const [favorite, setFavorite] = useState(false);
  const [shared, setShared] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [detailService, setDetailService] = useState<PartnerService | null>(null);
  const [lightbox, setLightbox] = useState<GalleryImage | null>(null);
  const [added, setAdded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [cartPopupOpen, setCartPopupOpen] = useState(false);
  const [pendingItemReplacement, setPendingItemReplacement] = useState<{ id: string; delta: number; otherStoreName?: string } | null>(null);
  const isPartnerClosed = Boolean(data?.partner && (!data.partner.open || data.partner.status === "closed"));

  const verifiedReviews = useMemo(() => {
    return data?.reviews ?? [];
  }, [data?.reviews]);

  const verifiedSummary = useMemo(() => {
    if (data?.reviewSummary) return data.reviewSummary;
    return {
      average: data?.partner?.rating ?? 0,
      total: 0,
      breakdown: [
        { star: 5, count: 0 },
        { star: 4, count: 0 },
        { star: 3, count: 0 },
        { star: 2, count: 0 },
        { star: 1, count: 0 },
      ],
    };
  }, [data?.reviewSummary, data?.partner?.rating]);

  useEffect(() => {
    setMounted(true);
    const onScroll = () => {
      setScrolledPastHero(window.scrollY > 140);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Real-time store status listener
  useEffect(() => {
    const unsub = onRealtimeEvent("partner.status_changed", (payload: any) => {
      const pid = payload?.partnerId || payload?.id;
      if (pid === partnerId && typeof payload.isOnline === "boolean") {
        setData((prev) => {
          if (!prev) return prev;
          const open = Boolean(payload.isOnline && (payload.isStoreOpen ?? true));
          return {
            ...prev,
            partner: {
              ...prev.partner,
              open,
              status: open ? "open" : "closed",
            },
          };
        });
      }
    });
    return unsub;
  }, [partnerId]);

  const getCategoryLabel = useCallback((service: PartnerService) => {
    return (service.categoryName || service.category || "Laundry Services").trim();
  }, []);

  const isServiceMatch = useCallback(
    (service: PartnerService, needleRaw?: string) => {
      if (!needleRaw) return false;
      const needleClean = needleRaw.toLowerCase().trim();
      if (requestedCategory) {
        const reqClean = requestedCategory.toLowerCase().trim();
        const sCat = getCategoryLabel(service).toLowerCase();
        const sCatId = (service.categoryId || "").toLowerCase().trim();
        if (sCat !== reqClean && sCatId !== reqClean && !sCat.includes(reqClean)) {
          return false;
        }
      }
      const resolvedCat = DEFAULT_CATEGORIES.find(
        (c) => c.id.toLowerCase() === needleClean,
      );
      const needle = (resolvedCat?.title ?? needleRaw).toLowerCase().trim();
      const sName = service.name.toLowerCase();
      const sDesc = (service.description || "").toLowerCase();
      if (
        service.id === needleRaw ||
        service.categoryId?.toLowerCase() === needleClean ||
        sName.includes(needle) ||
        needle.includes(sName)
      ) {
        return true;
      }
      const tokens = needle
        .split(/[\s&,/+-]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3 && t !== "cleaning" && t !== "service" && t !== "services");
      if (tokens.length > 0 && tokens.every((tk) => sName.includes(tk) || sDesc.includes(tk))) {
        return true;
      }
      return false;
    },
    [requestedCategory, getCategoryLabel],
  );

  const sortedServices = useMemo(() => {
    if (!data?.services) return [];
    if (!highlightService) return data.services;
    const matched: PartnerService[] = [];
    const rest: PartnerService[] = [];
    for (const s of data.services) {
      if (isServiceMatch(s, highlightService)) matched.push(s);
      else rest.push(s);
    }
    return [...matched, ...rest];
  }, [data?.services, highlightService, isServiceMatch]);

  const categoryTabs = useMemo(() => {
    if (!sortedServices.length) return [];
    const seen = new Set<string>();
    const tabs: string[] = [];
    for (const svc of sortedServices) {
      const label = getCategoryLabel(svc);
      if (label && !seen.has(label.toLowerCase())) {
        seen.add(label.toLowerCase());
        tabs.push(label);
      }
    }
    return tabs;
  }, [sortedServices, getCategoryLabel]);

  // Pre-select category when navigated from a specific category or category-tagged service
  useEffect(() => {
    if (!data?.services?.length) return;
    if (categoryInitRef.current === `${partnerId}:${requestedCategory || ""}`) return;
    categoryInitRef.current = `${partnerId}:${requestedCategory || ""}`;
    if (!requestedCategory) {
      setActiveCategory("All");
      return;
    }
    const reqClean = requestedCategory.toLowerCase().trim();
    const matchedSvc = data.services.find(
      (s) =>
        getCategoryLabel(s).toLowerCase() === reqClean ||
        (s.categoryId || "").toLowerCase().trim() === reqClean,
    );
    setActiveCategory(matchedSvc ? getCategoryLabel(matchedSvc) : "All");
  }, [data?.services, partnerId, requestedCategory, getCategoryLabel]);

  const groupedServices = useMemo(() => {
    const q = menuQuery.trim().toLowerCase();
    const filtered = sortedServices.filter((s) => {
      const catMatch =
        activeCategory === "All" ||
        getCategoryLabel(s).toLowerCase() === activeCategory.toLowerCase();
      if (!catMatch) return false;
      if (!q) return true;
      const catLabel = getCategoryLabel(s).toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        (s.description || "").toLowerCase().includes(q) ||
        catLabel.includes(q)
      );
    });
    const map = new Map<string, PartnerService[]>();
    for (const s of filtered) {
      const cat = getCategoryLabel(s);
      const list = map.get(cat) ?? [];
      list.push(s);
      map.set(cat, list);
    }
    return Array.from(map.entries()).map(([category, items]) => ({ category, items }));
  }, [sortedServices, activeCategory, menuQuery, getCategoryLabel]);

  // Auto-scroll to highlighted service when opened from home screen popular services or category listing
  useEffect(() => {
    if (!sortedServices.length || !highlightService) return;
    const matched = sortedServices.find((s) => isServiceMatch(s, highlightService));
    if (matched) {
      window.setTimeout(() => {
        const el = document.getElementById(`service-card-${matched.id}`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 350);
    }
  }, [sortedServices, highlightService, isServiceMatch]);

  // Keep local quantities strictly synchronized with active cart store (prevents ghost items on delete/clear)
  const quantitiesRef = useRef(quantities);
  quantitiesRef.current = quantities;

  useEffect(() => {
    const initial: Record<string, number> = {};
    cart.lines.forEach((line) => {
      initial[line.id] = line.qty;
    });
    setQuantities(initial);
  }, [cart.lines]);

  const load = useCallback(
    (forceRefresh = false) => {
      setError(null);
      // GET /api/partners/{id} · /services · /reviews (cached per partner)
      return fetchPartnerDetail(partnerId, { forceRefresh })
        .then((result) => {
          setData(result.data);
          setOffline(result.fromCache);
        })
        .catch(() => setError("We couldn't load this partner right now."));
    },
    [partnerId],
  );

  useEffect(() => {
    let alive = true;
    void load().then(() => {
      if (!alive) return;
    });
    const unsubCatalog = onRealtimeEvent("catalog.updated", (payload: any) => {
      const pid = payload?.partnerId || payload?.id;
      if (!pid || pid === partnerId) {
        invalidatePartnerDetail(partnerId);
        void load(true);
      }
    });
    return () => {
      alive = false;
      unsubCatalog();
    };
  }, [load, partnerId]);

  const step = useCallback(
    (id: string, delta: number) => {
      if (isPartnerClosed && delta > 0) {
        toast.error(
          `${data?.partner?.name || "This store"} is currently closed and not taking orders right now.`
        );
        return;
      }

      // Marketplace store isolation check
      if (delta > 0) {
        const otherStoreItem = cart.lines.find(
          (line) => line.partnerId && line.partnerId !== partnerId
        );
        if (otherStoreItem) {
          setPendingItemReplacement({
            id,
            delta,
            otherStoreName: otherStoreItem.partnerName || "another store",
          });
          return;
        }
      }

      const cartQty = cart.lines.find((line) => line.id === id)?.qty;
      const prevQty = cartQty ?? quantitiesRef.current[id] ?? 0;
      const nextQty = Math.max(0, prevQty + delta);

      setQuantities((prev) => ({ ...prev, [id]: nextQty }));

      // Sync with global cart store outside the React state updater to avoid StrictMode double-adds
      const svc = data?.services.find((s) => s.id === id);
      if (svc) {
        if (nextQty === 0) {
          cart.remove(id);
        } else {
          cart.add(
            {
              id: svc.id,
              name: svc.name,
              categoryName: getCategoryLabel(svc),
              price: svc.startingPrice,
              unit: svc.unit,
              image: resolveCategoryServiceImage(svc.name, svc.image, getCategoryLabel(svc)),
              description: svc.description,
              partnerId,
              partnerName: data?.partner.name,
            },
            delta,
          );
        }
      }
    },
    [data, partnerId, cart, isPartnerClosed, getCategoryLabel],
  );

  const summary = useMemo(() => {
    if (!data) return { count: 0, total: 0 };
    return data.services.reduce(
      (acc, service) => {
        const qty = quantities[service.id] ?? 0;
        return { count: acc.count + qty, total: acc.total + qty * service.startingPrice };
      },
      { count: 0, total: 0 },
    );
  }, [data, quantities]);

  const share = async () => {
    const url = typeof window !== "undefined" ? window.location.href : "";
    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({ title: data?.partner.name ?? "QuickPress", url });
      } else if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(url);
      }
      setShared(true);
      window.setTimeout(() => setShared(false), 1800);
    } catch {
      /* user dismissed the share sheet */
    }
  };

  const viewCart = async () => {
    if (summary.count === 0) return;
    // POST /api/cart
    await postPartnerCart({ partnerId, quantities });
    setAdded(true);
    window.setTimeout(() => {
      setAdded(false);
      void navigate({ to: "/checkout" });
    }, 400);
  };

  useEffect(() => {
    fetchFavouritePartners()
      .then((list) => {
        const found = list.some((p) => p.partnerId === partnerId || p.id === partnerId);
        setFavorite(found);
      })
      .catch(() => undefined);
  }, [partnerId]);

  const toggleFavorite = async () => {
    const next = !favorite;
    setFavorite(next);
    try {
      const res = await toggleFavouritePartner(partnerId);
      setFavorite(res.isFavourite);
      toast.success(res.isFavourite ? "Added store to favourites" : "Removed store from favourites");
    } catch {
      setFavorite(!next);
      toast.error("Couldn't update favourite store");
    }
  };

  return (
    <main className="relative min-h-screen overflow-x-hidden bg-zinc-50/70 dark:bg-zinc-950 scroll-smooth">
      <div className="relative mx-auto w-full max-w-md">
        {/* Top bar — transparent floating over cover banner until scrolled past hero */}
        <header
          className={`fixed top-0 inset-x-0 z-30 mx-auto w-full max-w-md flex items-center justify-between gap-2 px-4 pb-3 pt-[max(0.875rem,calc(env(safe-area-inset-top,0px)+0.5rem))] app-header-safe transition-all duration-200 ${scrolledPastHero || !data
              ? "bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md shadow-[0_2px_12px_-2px_rgba(0,0,0,0.08)]"
              : "bg-gradient-to-b from-black/50 via-black/20 to-transparent"
            }`}
        >
          <button
            type="button"
            aria-label="Go back"
            onClick={() => {
              if (window.history.length > 1) {
                window.history.back();
              } else {
                navigate({ to: "/home" });
              }
            }}
            className={`flex size-10 shrink-0 items-center justify-center rounded-full transition-all duration-200 active:scale-[0.94] ${scrolledPastHero || !data
                ? "bg-zinc-100 text-zinc-900 hover:bg-zinc-200"
                : "bg-white/92 text-zinc-900 shadow-sm hover:bg-white"
              }`}
          >
            <ArrowLeft className="size-5" />
          </button>
          <p
            className={`min-w-0 flex-1 truncate text-center text-sm font-extrabold tracking-tight text-foreground transition-opacity duration-200 ${scrolledPastHero ? "opacity-100" : "opacity-0 pointer-events-none"
              }`}
          >
            {data?.partner.name ?? "Laundry partner"}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-label={favorite ? "Remove partner from favourites" : "Add partner to favourites"}
              aria-pressed={favorite}
              onClick={() => void toggleFavorite()}
              className={`flex size-10 shrink-0 items-center justify-center rounded-full transition-all duration-200 active:scale-[0.9] ${scrolledPastHero || !data
                  ? "bg-zinc-100 hover:bg-zinc-200"
                  : "bg-white/92 shadow-sm hover:bg-white"
                }`}
            >
              <Heart
                className={`size-5 transition-all duration-200 ${favorite ? "scale-110 fill-current text-destructive" : "text-zinc-900"
                  }`}
              />
            </button>
            <button
              type="button"
              aria-label="Share partner"
              onClick={() => void share()}
              className={`flex size-10 shrink-0 items-center justify-center rounded-full transition-all duration-200 active:scale-[0.9] ${scrolledPastHero || !data
                  ? "bg-zinc-100 text-zinc-900 hover:bg-zinc-200"
                  : "bg-white/92 text-zinc-900 shadow-sm hover:bg-white"
                }`}
            >
              {shared ? <Check className="size-5 text-brand-green" /> : <Share2 className="size-5" />}
            </button>
          </div>
        </header>

        {error && !data ? (
          <div className="px-5 pt-28 pb-16 text-center">
            <p className="text-sm font-bold text-foreground">Couldn&apos;t load this partner</p>
            <p className="mt-2 text-xs text-muted-foreground">{error}</p>
            <button
              type="button"
              onClick={() => void load(true)}
              className="ripple mt-5 h-11 rounded-3xl bg-primary px-6 text-sm font-bold text-primary-foreground shadow-cta active:scale-[0.97]"
            >
              Try again
            </button>
          </div>
        ) : !data ? (
          <PartnerDetailSkeleton />
        ) : (
          <div className="pb-44">
            {/* Full-bleed Storefront Cover Hero */}
            <div className="relative h-52 w-full overflow-hidden bg-zinc-900">
              <img
                src={resolvePartnerCover(data.partner.cover)}
                alt={`${data.partner.name} storefront`}
                width={960}
                height={540}
                className="h-full w-full object-cover"
                loading="eager"
                decoding="async"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-black/35" />
            </div>

            {offline ? (
              <p className="mx-4 mt-3 rounded-2xl border border-border bg-card px-3.5 py-2.5 text-[11px] text-muted-foreground">
                Showing a saved copy of this store — reconnect to refresh.
              </p>
            ) : null}

            {/* Overlapping Elevated Identity Sheet */}
            <section className="relative z-10 -mt-10 px-4">
              <div className="rounded-3xl border border-zinc-200/80 bg-white dark:bg-zinc-900 p-4 shadow-sm">
                <div className="flex items-start gap-3.5">
                  <img
                    src={resolvePartnerLogo(data.partner.logo)}
                    alt={`${data.partner.name} logo`}
                    width={256}
                    height={256}
                    className="size-14 shrink-0 rounded-2xl border border-zinc-200/80 object-cover bg-muted"
                    loading="eager"
                    decoding="async"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <h1 className="truncate text-[17px] font-extrabold leading-tight tracking-tight text-foreground">
                        {data.partner.name}
                      </h1>
                      {data.partner.verified ? (
                        <BadgeCheck className="size-4 shrink-0 text-brand-green" />
                      ) : null}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-muted-foreground">
                      {data.partner.tagline}
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => reviewsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
                    className="flex items-center gap-1.5 text-left cursor-pointer active:opacity-80"
                  >
                    <ZomatoRatingBadge
                      rating={verifiedSummary.total > 0 ? verifiedSummary.average : 0}
                      reviewsCount={verifiedSummary.total}
                      isNewRating={verifiedSummary.total < 5}
                      size="md"
                    />
                    <span className="text-[11px] font-semibold text-muted-foreground">
                      {verifiedSummary.total > 0
                        ? `${verifiedSummary.total} ${verifiedSummary.total === 1 ? "review" : "reviews"}`
                        : "New Store"}
                    </span>
                  </button>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold border ${data.partner.open
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                        : "bg-amber-50 text-amber-800 border-amber-200/80"
                      }`}
                  >
                    <span
                      className={`size-1.5 rounded-full ${data.partner.open ? "bg-emerald-600" : "bg-amber-600"
                        }`}
                    />
                    {data.partner.open ? "Open now" : "Closed"}
                  </span>
                </div>
                {(data.partner as any)?.gstRegistrationType === "regular" ? (
                  <div className="mt-2">
                    <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-800">
                      Prices excl. 18% GST
                    </span>
                  </div>
                ) : null}

                <div className="mt-3.5 grid grid-cols-3 divide-x divide-zinc-100 border-t border-dashed border-zinc-200 pt-3 text-center">
                  <div className="px-1">
                    <p className="text-[9.5px] font-bold uppercase tracking-wider text-muted-foreground">Pickup</p>
                    <p className="mt-0.5 text-xs font-extrabold text-foreground">{data.partner.pickupEta}</p>
                  </div>
                  <div className="px-1">
                    <p className="text-[9.5px] font-bold uppercase tracking-wider text-muted-foreground">Delivery</p>
                    <p className="mt-0.5 text-xs font-extrabold text-foreground">{data.partner.deliveryEta}</p>
                  </div>
                  <div className="px-1">
                    <p className="text-[9.5px] font-bold uppercase tracking-wider text-muted-foreground">Distance</p>
                    <p className="mt-0.5 text-xs font-extrabold text-foreground">{data.partner.distanceKm} km</p>
                  </div>
                </div>

                {isPartnerClosed ? (
                  <div className="mt-3 flex items-center gap-2.5 rounded-2xl bg-amber-50 border border-amber-200/90 p-2.5 text-amber-900">
                    <Clock className="size-4 shrink-0 text-amber-600" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold leading-tight">Store is Currently Closed</p>
                      <p className="text-[11px] text-amber-700 leading-tight mt-0.5">
                        You can browse services &amp; pricing, ordering resumes when the store opens.
                      </p>
                    </div>
                  </div>
                ) : null}
              </div>
            </section>

            {/* Sticky In-Store Menu Search + Category Tabs */}
            <div className="sticky top-[calc(env(safe-area-inset-top,0px)+3.5rem)] z-20 mt-4 border-y border-zinc-200/80 bg-white/95 dark:bg-zinc-950/95 px-4 py-3 backdrop-blur-md">
              <label className="flex h-10 items-center gap-2 rounded-xl bg-zinc-100/90 dark:bg-zinc-900 px-3">
                <Search className="size-4 shrink-0 text-muted-foreground" />
                <input
                  value={menuQuery}
                  onChange={(e) => setMenuQuery(e.target.value)}
                  placeholder={`Search in ${data.partner.name} (Shirt, Dry Clean…)`}
                  className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
                />
                {menuQuery ? (
                  <button
                    type="button"
                    onClick={() => setMenuQuery("")}
                    aria-label="Clear search"
                    className="flex size-5 items-center justify-center rounded-full bg-zinc-200 text-zinc-700"
                  >
                    <X className="size-3" />
                  </button>
                ) : null}
              </label>

              {categoryTabs.length > 1 ? (
                <div className="no-scrollbar mt-2.5 flex gap-2 overflow-x-auto pb-0.5">
                  {["All", ...categoryTabs].map((cat) => {
                    const active = activeCategory.toLowerCase() === cat.toLowerCase();
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setActiveCategory(cat)}
                        className={`shrink-0 rounded-full border px-3.5 py-1 text-xs font-bold transition-all duration-200 active:scale-[0.96] ${active
                            ? "border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950"
                            : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                          }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            <div className="px-4">
              {/* Available services — Zomato Menu Rows */}
              <section className="mt-4">
                {groupedServices.length === 0 ? (
                  <div className="rounded-2xl border border-zinc-200/80 bg-white p-6 text-center">
                    <p className="text-sm font-bold text-foreground">No matching services found</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Try clearing your search or switching category tabs.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuQuery("");
                        setActiveCategory("All");
                      }}
                      className="mt-3 rounded-full bg-zinc-950 px-4 py-1.5 text-xs font-bold text-white"
                    >
                      Show all services
                    </button>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {groupedServices.map(({ category, items }) => (
                      <div key={category} className="rounded-3xl border border-zinc-200/80 bg-white dark:bg-zinc-900 p-4 shadow-2xs">
                        <div className="flex items-center justify-between border-b border-zinc-100 pb-2.5">
                          <h2 className="text-sm font-extrabold tracking-tight text-zinc-950 dark:text-zinc-100">
                            {category}
                          </h2>
                          <span className="text-[11px] font-semibold text-muted-foreground">
                            {items.length} {items.length === 1 ? "item" : "items"}
                          </span>
                        </div>

                        <div className="divide-y divide-zinc-100">
                          {items.map((service) => {
                            const qty = quantities[service.id] ?? 0;
                            const isHighlighted = isServiceMatch(service, highlightService);
                            const catLabel = getCategoryLabel(service);
                            return (
                              <div
                                id={`service-card-${service.id}`}
                                key={service.id}
                                className={`flex items-start gap-3.5 py-4 first:pt-3 last:pb-1 transition-all duration-300 ${isHighlighted ? "rounded-2xl bg-emerald-50/60 px-2.5 -mx-2.5 ring-2 ring-emerald-500/40" : ""
                                  }`}
                              >
                                {/* Left Content */}
                                <div className="min-w-0 flex-1">
                                  {catLabel ? (
                                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                                      {catLabel}
                                    </p>
                                  ) : null}
                                  <h3 className="mt-0.5 text-[14px] font-extrabold leading-snug text-zinc-950 dark:text-zinc-100">
                                    {service.name}
                                  </h3>
                                  <div className="mt-1 flex items-center gap-1.5 text-xs">
                                    <span className="font-extrabold text-zinc-950 dark:text-white">
                                      ₹{service.startingPrice}
                                    </span>
                                    <span className="text-[11px] text-muted-foreground">{service.unit}</span>
                                    <span className="size-1 rounded-full bg-zinc-300" />
                                    <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                                      <Clock className="size-3" /> {service.deliveryEta}
                                    </span>
                                  </div>
                                  {service.description ? (
                                    <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                                      {service.description}
                                    </p>
                                  ) : null}
                                  <div className="mt-2.5 flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setDetailService(service)}
                                      className="inline-flex items-center gap-0.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[10.5px] font-bold text-zinc-800 transition-colors hover:bg-zinc-100 active:scale-[0.97]"
                                    >
                                      More details
                                      <ChevronRight className="size-3" />
                                    </button>
                                    {!service.available ? (
                                      <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-500">
                                        Unavailable
                                      </span>
                                    ) : null}
                                  </div>
                                </div>

                                {/* Right Photo + Overlapping + ADD / Stepper */}
                                <div className="relative w-24 shrink-0 pb-3.5">
                                  <img
                                    src={resolveCategoryServiceImage(service.name, service.image, catLabel)}
                                    alt={service.name}
                                    width={640}
                                    height={640}
                                    loading="lazy"
                                    className="h-[86px] w-24 rounded-2xl border border-zinc-100 object-cover bg-muted"
                                    decoding="async"
                                  />
                                  {qty > 0 ? (
                                    <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[84px]">
                                      <div className="flex h-8 items-center justify-between rounded-xl bg-emerald-600 px-2 text-white shadow-md">
                                        <button
                                          type="button"
                                          aria-label="Decrease quantity"
                                          onClick={() => step(service.id, -1)}
                                          className="flex size-5 items-center justify-center rounded-md active:scale-90"
                                        >
                                          <Minus className="size-3.5 stroke-[2.5]" />
                                        </button>
                                        <span className="text-xs font-extrabold tabular-nums">{qty}</span>
                                        <button
                                          type="button"
                                          aria-label="Increase quantity"
                                          onClick={() => step(service.id, 1)}
                                          className="flex size-5 items-center justify-center rounded-md active:scale-90"
                                        >
                                          <Plus className="size-3.5 stroke-[2.5]" />
                                        </button>
                                      </div>
                                    </div>
                                  ) : isPartnerClosed ? (
                                    <button
                                      type="button"
                                      disabled
                                      className="absolute bottom-0 left-1/2 -translate-x-1/2 flex h-8 w-[84px] items-center justify-center rounded-xl border border-zinc-200 bg-zinc-100 text-[11px] font-bold text-zinc-400 cursor-not-allowed"
                                    >
                                      Closed
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={!service.available}
                                      onClick={() => step(service.id, 1)}
                                      className="absolute bottom-0 left-1/2 -translate-x-1/2 flex h-8 w-[84px] items-center justify-center gap-1 rounded-xl border border-emerald-600 bg-white text-[11.5px] font-black text-emerald-700 shadow-md transition-all active:scale-95 disabled:border-zinc-200 disabled:bg-zinc-100 disabled:text-zinc-400"
                                    >
                                      <Plus className="size-3 stroke-[2.6]" /> ADD
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Store information & collapsible weekly schedule */}
              <section className="mt-6">
                <SectionHeading title="Store information" />
                <div className="mt-3 rounded-3xl border border-zinc-200/80 bg-white dark:bg-zinc-900 divide-y divide-zinc-100 overflow-hidden">
                  <InfoRow icon={MapPin} label="Address" value={data.partner.address} />
                  <InfoRow icon={Clock} label="Working hours" value={data.partner.workingHours} />
                  <InfoRow
                    icon={Store}
                    label="Experience"
                    value={`${data.partner.yearsInBusiness} years in business`}
                  />

                  {data.partner.hours && data.partner.hours.length > 0 ? (
                    <div className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setShowWeeklyHours((prev) => !prev)}
                        className="flex w-full items-center justify-between text-xs font-bold text-emerald-700"
                      >
                        <span>View weekly schedule</span>
                        <ChevronDown
                          className={`size-4 transition-transform duration-200 ${showWeeklyHours ? "rotate-180" : ""
                            }`}
                        />
                      </button>
                      {showWeeklyHours ? (
                        <div className="mt-3 divide-y divide-zinc-100 border-t border-zinc-100 pt-1">
                          {data.partner.hours.map((slot) => (
                            <div
                              key={slot.day}
                              className="flex items-center justify-between py-2 text-[11px]"
                            >
                              <span className="font-semibold text-foreground">{slot.day}</span>
                              <span className="text-muted-foreground">
                                {slot.closed ? "Closed" : `${slot.opensAt} – ${slot.closesAt}`}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <p className="mt-2.5 px-1 text-xs leading-relaxed text-muted-foreground">
                  {data.partner.about || "Professional laundry & dry cleaning partner store."}
                </p>
              </section>

              {/* Customer reviews */}
              <section ref={reviewsRef} className="mt-6 scroll-mt-24">
                <SectionHeading title="Customer reviews" />
                <div className="card-soft mt-4 flex items-center gap-4 border border-border p-4">
                  <div className="shrink-0 text-center">
                    <p className="text-2xl font-bold leading-none text-foreground">
                      {verifiedSummary.average.toFixed(1)}
                    </p>
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      {verifiedSummary.total} {verifiedSummary.total === 1 ? "review" : "reviews"}
                    </p>
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    {(Array.isArray(verifiedSummary?.breakdown) ? verifiedSummary.breakdown : []).map((row) => {
                      const width = verifiedSummary.total
                        ? Math.round((row.count / verifiedSummary.total) * 100)
                        : 0;
                      return (
                        <div key={row.star} className="flex items-center gap-2 text-[10px]">
                          <span className="w-3 text-muted-foreground">{row.star}</span>
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                            <span
                              className="block h-full rounded-full bg-primary transition-all duration-500"
                              style={{ width: `${width}%` }}
                            />
                          </span>
                          <span className="w-5 text-right text-muted-foreground">{row.count}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="stagger-children mt-4 space-y-3">
                  {verifiedReviews.length === 0 ? (
                    <p className="card-soft border border-border p-4 text-xs text-muted-foreground">
                      No customer reviews yet for this store.
                    </p>
                  ) : null}
                  {verifiedReviews.map((review) => {
                    const firstLetter = (review.name || "Customer").trim().charAt(0).toUpperCase();
                    return (
                      <div key={review.id} className="card-soft border border-border p-4">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex size-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br font-black text-sm shadow-xs uppercase select-none ${getAvatarGradient(
                              review.name,
                            )}`}
                            aria-label={review.name}
                          >
                            {firstLetter}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="text-sm font-bold text-foreground">{review.name}</p>
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 border border-emerald-100">
                                Verified Order
                              </span>
                            </div>
                            <p className="text-[11px] font-medium text-muted-foreground">
                              {formatReviewTimeAgo(review.date)}
                            </p>
                          </div>
                          <span className="ml-auto flex shrink-0 items-center gap-1 rounded-full bg-primary/15 px-2 py-1 text-[11px] font-bold text-brand-dark">
                            <Star className="size-3 fill-current" />
                            {review.rating}
                          </span>
                        </div>
                        {review.text ? (
                          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                            {review.text}
                          </p>
                        ) : null}
                        {review.tags && review.tags.length > 0 ? (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {review.tags.map((tag) => (
                              <span
                                key={tag}
                                className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-700"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {review.reply ? (
                          <div className="mt-3 rounded-2xl border border-zinc-200/90 bg-zinc-50/80 p-3.5 text-xs shadow-2xs">
                            <div className="flex items-center gap-1.5 font-bold text-zinc-950">
                              <Store className="size-3.5 text-emerald-600" />
                              <span>Response from store:</span>
                            </div>
                            <p className="mt-1 text-zinc-700 leading-relaxed font-normal">
                              {review.reply}
                            </p>
                            {review.repliedAt ? (
                              <p className="mt-1.5 text-[10px] font-medium text-zinc-400">
                                Replied {formatReviewTimeAgo(review.repliedAt)}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Shop features */}
              <section className="mt-8">
                <SectionHeading title="Shop features" />
                <div className="stagger-children mt-4 grid grid-cols-2 gap-3">
                  {data.features.map((feature, index) => {
                    const Icon = FEATURE_ICONS[feature.icon] ?? Sparkles;
                    return (
                      <div
                        key={feature.id} className="card-soft flex items-center gap-2.5 border border-border p-3"
                      >
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-2xl bg-secondary/10 text-brand-green">
                          <Icon className="size-4" />
                        </span>
                        <span className="text-[11px] font-semibold leading-tight text-foreground">
                          {feature.title}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Gallery */}
              {data.gallery.length > 0 ? (
                <section className="mt-8">
                  <SectionHeading title={`Shop gallery (${data.gallery.length})`} />
                  <div className="stagger-children no-scrollbar -mx-5 mt-4 flex gap-3 overflow-x-auto px-5 pb-1">
                    {data.gallery.map((shot) => (
                      <button
                        key={shot.id}
                        type="button"
                        onClick={() => setLightbox(shot)}
                        className="card-soft w-44 shrink-0 overflow-hidden border border-border text-left transition-all duration-300 hover:border-primary/60 active:scale-[0.96]"
                      >
                        <img
                          src={shot.image}
                          alt={`${shot.caption} at ${data.partner.name}`}
                          width={800}
                          height={600}
                          loading="lazy"
                          className="h-28 w-full object-cover bg-muted"
                          decoding="async"
                        />
                        <p className="px-3 py-2.5 text-[11px] font-bold text-foreground truncate">
                          {shot.caption}
                        </p>
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}

              {/* Store policies */}
              <section className="mt-8">
                <SectionHeading title="Store policies" />
                <div className="card-soft mt-4 space-y-2.5 border border-border p-4">
                  {(data.partner.policies || []).map((policy) => (
                    <p key={policy} className="flex gap-2 text-xs leading-relaxed text-muted-foreground">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-brand-green" />
                      {policy}
                    </p>
                  ))}
                </div>
              </section>
            </div>
          </div>
        )}
      </div>

      {/* Sticky bottom bar matching Navbar dimensions & styling (hide when service sheet is open) */}
      {detailService ? null : <FloatingCartBar hasBottomNav={false} />}

      {/* Service details sheet */}
      {detailService ? (
        <div className="fixed inset-0 z-50">
          <button
            type="button"
            aria-label="Close service details"
            onClick={() => setDetailService(null)}
            className="animate-overlay-in absolute inset-0 bg-brand-dark/40 backdrop-blur-[2px]"
          />
          <div className="absolute inset-x-0 bottom-0">
            <div className="animate-sheet-up mx-auto w-full max-w-md rounded-t-[2rem] bg-card p-5 pb-12 sm:pb-8 shadow-2xl">
              <span className="mx-auto block h-1.5 w-12 rounded-full bg-border" />
              <div className="mt-5 flex items-center gap-4">
                <img
                  src={detailService.image}
                  alt={detailService.name}
                  width={640}
                  height={640}
                  loading="lazy"
                  className="size-16 rounded-2xl object-cover"
                  decoding="async"
                />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-foreground">{detailService.name}</p>
                  {getCategoryLabel(detailService) ? (
                    <p className="mt-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      {getCategoryLabel(detailService)}
                    </p>
                  ) : null}
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    ₹{detailService.startingPrice} {detailService.unit}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Clock className="size-3" /> {detailService.deliveryEta}
                  </p>
                </div>
              </div>
              <div className="max-h-[45vh] overflow-y-auto pr-1">
                <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
                  {detailService.description}
                </p>

                <p className="mt-5 text-sm font-bold text-foreground">How it works</p>
                <ol className="mt-3 space-y-3">
                  {SERVICE_PROCESS.map((stepItem, i) => (
                    <li key={stepItem.title} className="flex gap-3">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-[11px] font-bold text-brand-dark">
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground">{stepItem.title}</p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                          {stepItem.detail}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>

                <div className="card-soft mt-5 flex items-center justify-between border border-border p-3">
                  <span className="text-[11px] text-muted-foreground">Delivery time</span>
                  <span className="flex items-center gap-1 text-xs font-bold text-foreground">
                    <Clock className="size-3.5" /> {detailService.deliveryEta}
                  </span>
                </div>
              </div>

              {isPartnerClosed ? (
                <div className="mt-5 space-y-2">
                  <div className="rounded-xl bg-amber-50 border border-amber-200/80 px-3 py-2 text-center text-xs font-semibold text-amber-800">
                    Store is currently closed and not taking orders
                  </div>
                  <button
                    type="button"
                    disabled
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-3xl bg-zinc-100 text-zinc-400 border border-zinc-200 text-sm font-bold cursor-not-allowed"
                  >
                    Store Closed
                  </button>
                </div>
              ) : (
                <>
                  <div className="mt-5">
                    <Stepper
                      large
                      qty={quantities[detailService.id] ?? 0}
                      onStep={(delta) => step(detailService.id, delta)}
                    />
                  </div>

                  <button
                    type="button"
                    disabled={!detailService.available}
                    onClick={() => {
                      if ((quantities[detailService.id] ?? 0) === 0) step(detailService.id, 1);
                      setDetailService(null);
                    }}
                    className="ripple mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-3xl bg-primary text-sm font-bold text-primary-foreground shadow-cta transition-all duration-300 hover:brightness-[1.03] active:scale-[0.985] disabled:opacity-50"
                  >
                    <Plus className="size-4" />
                    Add to cart · ₹
                    {detailService.startingPrice * Math.max(1, quantities[detailService.id] ?? 0)}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Gallery lightbox */}
      {lightbox ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center px-5">
          <button
            type="button"
            aria-label="Close gallery"
            onClick={() => setLightbox(null)}
            className="animate-overlay-in absolute inset-0 bg-brand-dark/70 backdrop-blur-[2px]"
          />
          <div className="card-soft animate-pop relative w-full max-w-md overflow-hidden border border-border">
            <img
              src={lightbox.image}
              alt={lightbox.caption}
              width={1280}
              height={960}
              className="h-64 w-full object-cover"
              loading="lazy"
              decoding="async"
            />
            <div className="flex items-center justify-between p-4">
              <p className="text-sm font-bold text-foreground">{lightbox.caption}</p>
              <button
                type="button"
                aria-label="Close gallery"
                onClick={() => setLightbox(null)}
                className="flex size-9 items-center justify-center rounded-2xl bg-muted text-foreground transition-all duration-300 hover:bg-accent active:scale-[0.9]"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {/* Single-Store Cart Isolation Dialog */}
      {pendingItemReplacement && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl border border-zinc-100 text-center animate-in slide-in-from-bottom-4 duration-300">
            <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 mb-3 border border-amber-100">
              <Store className="size-6" />
            </div>
            <h3 className="text-base font-black text-zinc-900">Replace items in cart?</h3>
            <p className="mt-1.5 text-xs text-zinc-500 leading-relaxed">
              Your cart currently contains services from <span className="font-bold text-zinc-800">{pendingItemReplacement.otherStoreName}</span>. Do you want to discard them and start a new order with <span className="font-bold text-zinc-800">{data?.partner.name}</span>?
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPendingItemReplacement(null)}
                className="w-full py-2.5 text-xs font-bold rounded-xl border border-zinc-200 text-zinc-700 hover:bg-zinc-50 active:scale-95 transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const pending = pendingItemReplacement;
                  setPendingItemReplacement(null);
                  cart.clear();
                  setQuantities({});
                  if (pending) {
                    const svc = data?.services.find((s) => s.id === pending.id);
                    if (svc) {
                      setQuantities({ [pending.id]: pending.delta });
                      cart.add(
                        {
                          id: svc.id,
                          name: svc.name,
                          categoryName: getCategoryLabel(svc),
                          price: svc.startingPrice,
                          unit: svc.unit,
                          image: resolveCategoryServiceImage(svc.name, svc.image, getCategoryLabel(svc)),
                          description: svc.description,
                          partnerId,
                          partnerName: data?.partner.name,
                        },
                        pending.delta,
                      );
                      toast.success(`Cart updated with ${data?.partner.name}`);
                    }
                  }
                }}
                className="w-full py-2.5 text-xs font-bold rounded-xl bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 active:scale-95 transition-all cursor-pointer"
              >
                Replace Cart
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function SectionHeading({ title }: { title: string }) {
  return <h2 className="text-base font-bold tracking-tight text-foreground">{title}</h2>;
}

function InfoRow({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-3 p-3.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-brand-dark">
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
          {label}
        </p>
        <p className="mt-0.5 text-xs font-semibold leading-relaxed text-foreground">{value}</p>
      </div>
      <ChevronRight className="mt-2 size-4 shrink-0 text-muted-foreground" />
    </div>
  );
}

function Stepper({
  qty,
  onStep,
  large = false,
}: {
  qty: number;
  onStep: (delta: number) => void;
  large?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between rounded-2xl border transition-all duration-300 ${qty > 0 ? "border-primary bg-primary/10" : "border-border bg-muted/60"
        } ${large ? "px-4 py-2.5" : "px-2 py-1.5"}`}
    >
      <button
        type="button"
        aria-label="Decrease quantity"
        disabled={qty === 0}
        onClick={() => onStep(-1)}
        className={`flex items-center justify-center rounded-xl bg-card text-foreground shadow-soft transition-all duration-300 active:scale-[0.88] disabled:opacity-40 ${large ? "size-10" : "size-7"
          }`}
      >
        <Minus className={large ? "size-4" : "size-3.5"} />
      </button>
      <span
        key={qty}
        className={`animate-pop font-bold tabular-nums text-foreground ${large ? "text-xl" : "text-sm"
          }`}
      >
        {qty}
      </span>
      <button
        type="button"
        aria-label="Increase quantity"
        onClick={() => onStep(1)}
        className={`flex items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-cta transition-all duration-300 active:scale-[0.88] ${large ? "size-10" : "size-7"
          }`}
      >
        <Plus className={large ? "size-4" : "size-3.5"} />
      </button>
    </div>
  );
}
