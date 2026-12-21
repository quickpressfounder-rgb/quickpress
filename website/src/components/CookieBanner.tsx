import React, { useState, useEffect } from "react";
import { PageType } from "@/types";
import { IconClose } from "@/components/Icons";
import { syncAnalyticsConsent } from "@/utils/analytics";
import { apiUrl } from "@/utils/api";

interface CookiePreferencesState {
  essential: boolean;
  functional: boolean;
  analytics: boolean;
}

const CONSENT_STORAGE_KEY = "quickpress_cookie_consent";
const CONSENT_POLICY_VERSION = "DPDP-2026-v1";

function logCookieConsent(choice: string, prefs: CookiePreferencesState) {
  try {
    fetch(apiUrl("/api/public/cookie-consent"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        essential: true,
        functional: prefs.functional,
        analytics: prefs.analytics,
        consentStatus: choice,
        policyVersion: CONSENT_POLICY_VERSION,
        sourceUrl: typeof window !== "undefined" ? window.location.pathname : "/",
      }),
    }).catch(() => {});
  } catch {
    // Non-blocking audit log
  }
}

export function CookieBanner({ onNavigate }: { onNavigate: (page: PageType) => void }) {
  const [isVisible, setIsVisible] = useState(false);
  const [showPreferences, setShowPreferences] = useState(false);
  const [preferences, setPreferences] = useState<CookiePreferencesState>({
    essential: true,
    functional: true,
    analytics: false,
  });

  useEffect(() => {
    try {
      const saved = localStorage.getItem(CONSENT_STORAGE_KEY);
      if (!saved) {
        setIsVisible(true);
      } else {
        const parsed = JSON.parse(saved) as Partial<CookiePreferencesState>;
        setPreferences({
          essential: true,
          functional: parsed.functional ?? true,
          analytics: Boolean(parsed.analytics),
        });
      }
    } catch {
      setIsVisible(true);
    }

    const handleReopen = () => {
      try {
        const saved = localStorage.getItem(CONSENT_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as Partial<CookiePreferencesState>;
          setPreferences({
            essential: true,
            functional: parsed.functional ?? true,
            analytics: Boolean(parsed.analytics),
          });
        }
      } catch {
        // Keep current state
      }
      setShowPreferences(true);
      setIsVisible(true);
    };

    window.addEventListener("qp:open-cookie-consent", handleReopen);
    return () => window.removeEventListener("qp:open-cookie-consent", handleReopen);
  }, []);

  const persistConsent = (choice: string, nextPrefs: CookiePreferencesState) => {
    const record = {
      essential: true,
      functional: nextPrefs.functional,
      analytics: nextPrefs.analytics,
      consentStatus: choice,
      policyVersion: CONSENT_POLICY_VERSION,
      timestamp: new Date().toISOString(),
    };
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(record));
    } catch {
      // Ignore storage failures
    }
    setPreferences({ ...nextPrefs, essential: true });
    syncAnalyticsConsent(nextPrefs.analytics);
    logCookieConsent(choice, nextPrefs);
    setShowPreferences(false);
    setIsVisible(false);
  };

  const handleAcceptAll = () => {
    persistConsent("accepted_all", { essential: true, functional: true, analytics: true });
  };

  const handleRejectNonEssential = () => {
    persistConsent("rejected_non_essential", { essential: true, functional: false, analytics: false });
  };

  const handleSavePreferences = () => {
    persistConsent("custom_preferences", { ...preferences, essential: true });
  };

  if (!isVisible) return null;

  return (
    <div
      role="dialog"
      aria-label="Cookie Consent Preferences"
      className="fixed bottom-16 md:bottom-4 left-3 right-3 sm:left-4 sm:right-4 md:left-auto md:right-6 md:max-w-lg z-40"
    >
      <div className="bg-white text-[#0C0C0C] p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-[#DDE5ED] shadow-xl max-h-[82dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 mb-2">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#048A4C] block mb-0.5">
              Privacy &amp; Cookie Consent
            </span>
            <h3 className="text-base font-bold text-[#0C0C0C] tracking-tight">
              Choose how QuickPress uses cookies
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setIsVisible(false)}
            className="text-[#666666] hover:text-[#0C0C0C] p-1 rounded-lg hover:bg-[#F4F7F9] cursor-pointer transition-colors"
            aria-label="Dismiss cookie notice"
          >
            <IconClose className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[#4B5563] leading-relaxed mb-4">
          Essential cookies keep pickup booking and OTP session state working. With your consent under DPDP Act 2023, optional cookies remember city preferences and measure performance.
        </p>

        {showPreferences && (
          <div className="p-3.5 mb-4 rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] text-xs space-y-3 text-[#333333]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-[#0C0C0C]">Strictly Necessary Cookies</p>
                <p className="text-[11px] text-[#666666]">Required for navigation, form CSRF safety, and session continuity.</p>
              </div>
              <span className="text-[10px] text-[#048A4C] font-bold bg-[#E8F5EE] px-2 py-0.5 rounded-full shrink-0">
                Always Active
              </span>
            </div>

            <label className="flex items-start justify-between gap-3 cursor-pointer pt-2 border-t border-[#DDE5ED]">
              <div>
                <p className="font-semibold text-[#0C0C0C]">Functional &amp; City Preferences</p>
                <p className="text-[11px] text-[#666666]">Remembers your selected locality, language, and service preferences.</p>
              </div>
              <input
                type="checkbox"
                checked={preferences.functional}
                onChange={(e) => setPreferences({ ...preferences, functional: e.target.checked })}
                className="mt-0.5 w-4 h-4 accent-[#05AC5F] rounded cursor-pointer shrink-0"
              />
            </label>

            <label className="flex items-start justify-between gap-3 cursor-pointer pt-2 border-t border-[#DDE5ED]">
              <div>
                <p className="font-semibold text-[#0C0C0C]">Usage &amp; Reliability Analytics</p>
                <p className="text-[11px] text-[#666666]">Helps our engineering team fix slow pages and checkout drop-offs.</p>
              </div>
              <input
                type="checkbox"
                checked={preferences.analytics}
                onChange={(e) => setPreferences({ ...preferences, analytics: e.target.checked })}
                className="mt-0.5 w-4 h-4 accent-[#05AC5F] rounded cursor-pointer shrink-0"
              />
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 mb-3">
          <button
            type="button"
            onClick={handleAcceptAll}
            className="px-4 py-2 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold transition-colors cursor-pointer"
          >
            Accept All
          </button>
          {!showPreferences ? (
            <button
              type="button"
              onClick={() => setShowPreferences(true)}
              className="px-3.5 py-2 rounded-xl border border-[#DDE5ED] hover:border-[#05AC5F] bg-[#F9FAFC] text-[#0C0C0C] text-xs font-semibold transition-colors cursor-pointer"
            >
              Manage Preferences
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSavePreferences}
              className="px-3.5 py-2 rounded-xl border border-[#05AC5F] bg-[#E8F5EE] hover:bg-[#D5EFE0] text-[#048A4C] text-xs font-bold transition-colors cursor-pointer"
            >
              Save Preferences
            </button>
          )}
          <button
            type="button"
            onClick={handleRejectNonEssential}
            className="px-3 py-2 rounded-xl text-[#4B5563] hover:text-[#0C0C0C] hover:bg-[#F4F7F9] text-xs font-medium transition-colors cursor-pointer"
          >
            Reject Non-Essential
          </button>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-[#666666] border-t border-[#DDE5ED] pt-2.5">
          <button
            type="button"
            onClick={() => {
              setIsVisible(false);
              onNavigate("privacy");
            }}
            className="hover:text-[#048A4C] underline cursor-pointer"
          >
            Privacy Policy
          </button>
          <span>•</span>
          <button
            type="button"
            onClick={() => {
              setIsVisible(false);
              onNavigate("terms");
            }}
            className="hover:text-[#048A4C] underline cursor-pointer"
          >
            Cookie &amp; Terms Policy
          </button>
        </div>
      </div>
    </div>
  );
}
