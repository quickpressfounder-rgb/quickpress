import { Link, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
import { Bell, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { PartnerSidebar } from "./PartnerSidebar";
import { PartnerDesktopTopBar } from "./PartnerDesktopTopBar";
import { PartnerBottomNav } from "../PartnerBottomNav";
import { StoreStatusControlModal } from "./OfflineConfirmModal";
import { partnerRoutes, type PartnerTabId } from "../../navigation/partner-routes";
import { fetchPartnerProfile, getCachedPartnerProfile, getCleanPartnerName } from "../../api/partner/partner-profile-api";
import { usePartnerContext } from "../../context/PartnerContext";
import { useLanguage } from "../../lib/i18n";

export function PartnerLayout({
  children,
  activeTab,
  title,
  subtitle,
  searchQuery,
  onSearchChange,
  hideBottomNav = false,
}: {
  children: ReactNode;
  activeTab?: PartnerTabId;
  title?: string;
  subtitle?: string;
  searchQuery?: string;
  onSearchChange?: (q: string) => void;
  hideBottomNav?: boolean;
}) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { session, hydrating, isOnline, pauseMode, countdownLabel, setOnline, signOut } = usePartnerContext();
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [shopName, setShopName] = useState<string>(() => {
    const cached = getCachedPartnerProfile();
    return getCleanPartnerName([
      cached?.businessName,
      cached?.ownerName,
      cached?.name,
      session?.businessName,
      session?.ownerName,
      (session as any)?.account?.ownerName,
      (session as any)?.account?.name,
      (session as any)?.name,
    ], "QuickPress Partner");
  });
  const [shopLogo, setShopLogo] = useState<string>(() => {
    const cached = getCachedPartnerProfile();
    return (
      cached?.logo ||
      cached?.logoUrl ||
      cached?.storeImage ||
      cached?.image ||
      (session as any)?.storeImage ||
      (session as any)?.logoUrl ||
      (session as any)?.logo ||
      ""
    );
  });

  // Strict Auth Guard: If not logged in, redirect to login screen
  useEffect(() => {
    if (!hydrating && !session) {
      void navigate({ to: partnerRoutes.auth });
    }
  }, [hydrating, session, navigate]);

  useEffect(() => {
    const cleanSessionName = getCleanPartnerName([
      session?.businessName,
      session?.ownerName,
      (session as any)?.account?.ownerName,
      (session as any)?.account?.name,
    ], "");
    if (cleanSessionName) {
      setShopName(cleanSessionName);
    }
  }, [session?.businessName, session?.ownerName]);

  useEffect(() => {
    if (!session) return;
    let alive = true;
    fetchPartnerProfile()
      .then((p: any) => {
        if (!alive || !p) return;
        const real = getCleanPartnerName([p.businessName, p.ownerName, p.name, p.storeName], "");
        if (real) setShopName(real);
        const found = p.logo || p.logoUrl || p.storeImage || p.image;
        if (found) {
          setShopLogo(found);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [session]);

  // Listen to live profile and logo updates
  useEffect(() => {
    const handleProfileUpdate = (e: any) => {
      const updated = e.detail;
      if (!updated) return;
      const updatedName = getCleanPartnerName([
        updated.businessName,
        updated.ownerName,
        updated.name,
        updated.storeName,
      ], "");
      if (updatedName) setShopName(updatedName);
      const found = updated.logo || updated.logoUrl || updated.storeImage || updated.image;
      if (found) setShopLogo(found);
    };
    window.addEventListener("qp:partner-profile-updated", handleProfileUpdate);
    return () => {
      window.removeEventListener("qp:partner-profile-updated", handleProfileUpdate);
    };
  }, []);

  const handleToggleStatus = () => {
    setStatusModalOpen(true);
  };

  const handleConfirmOffline = (
    reason: string,
    durationMinutes?: number,
    pauseModeChoice?: "timed" | "closing_today" | "manual",
  ) => {
    const isTimed = pauseModeChoice === "timed" && Boolean(durationMinutes && durationMinutes > 0);
    setStatusModalOpen(false);
    void setOnline(false, {
      reason,
      ...(isTimed && durationMinutes !== undefined ? { durationMinutes } : {}),
      pauseMode: isTimed ? "timed" : (pauseModeChoice ?? "manual"),
    });
    toast.warning(`${t("Store paused:", "Store paused:")} ${t(reason, reason)}`, {
      description: isTimed
        ? t("Stays offline for {minutes} minutes, then auto-resumes.", { minutes: durationMinutes ?? 0 }, `Stays offline for ${durationMinutes} minutes, then auto-resumes.`)
        : t("Stays offline until you switch Live.", "Stays offline until you switch Live."),
    });
  };

  const handleConfirmOnline = () => {
    setStatusModalOpen(false);
    void setOnline(true);
    toast.success(t("Store is now LIVE — ready to receive laundry orders", "Store is now LIVE — ready to receive laundry orders"));
  };

  const activeTimedCountdown = !isOnline && pauseMode === "timed" ? countdownLabel : null;

  const handleLogout = async () => {
    try {
      signOut();
      void navigate({ to: partnerRoutes.auth });
    } catch {
      void navigate({ to: partnerRoutes.auth });
    }
  };

  // Show loading indicator while checking authentication session
  if (hydrating || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white text-black">
        <div className="flex flex-col items-center gap-3">
          <div className="size-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
          <p className="text-xs font-bold text-zinc-600">{t("Checking store session...", "Checking store session...")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-black flex flex-col w-full max-w-full overflow-x-clip">
      {/* Full-Width Desktop Top Bar (>= md) matching Zomato layout */}
      <PartnerDesktopTopBar
        {...(title !== undefined ? { title } : {})}
        {...(subtitle !== undefined ? { subtitle } : {})}
        shopName={shopName}
        shopLogo={shopLogo}
        isOnline={isOnline}
        countdownLabel={activeTimedCountdown}
        onToggleStatus={handleToggleStatus}
        onLogout={handleLogout}
        {...(searchQuery !== undefined ? { searchQuery } : {})}
        {...(onSearchChange !== undefined ? { onSearchChange } : {})}
      />

      <div className="flex flex-1 min-h-0 w-full max-w-full overflow-x-clip">
        {/* Desktop Left Sidebar (>= md) */}
        <PartnerSidebar
          shopName={shopName}
          shopLogo={shopLogo}
          isOnline={isOnline}
          countdownLabel={activeTimedCountdown}
          onToggleStatus={handleToggleStatus}
          onLogout={handleLogout}
        />

        {/* Page Content */}
        <main className="flex-1 min-w-0 overflow-x-clip bg-white pb-24 md:pb-8 w-full max-w-full">
          {children}
        </main>
      </div>
      {/* Universal Clean Bottom Navigation Bar (< md) */}
      {activeTab && !hideBottomNav ? (
        <div className="md:hidden">
          <PartnerBottomNav active={activeTab} />
        </div>
      ) : null}
      <StoreStatusControlModal
        isOpen={statusModalOpen}
        mode={isOnline ? "offline" : "online"}
        onClose={() => setStatusModalOpen(false)}
        onConfirmOffline={handleConfirmOffline}
        onConfirmOnline={handleConfirmOnline}
      />
    </div>
  );
}
