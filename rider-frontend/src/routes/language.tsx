import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { CaptainLanguageSelector } from "../components/auth/CaptainLanguageSelector";
import { useLanguage } from "../lib/i18n";

import { readSession } from "../api/core/session-store";
import { isRiderApproved, isRiderOnboarded } from "../lib/auth-guard";

export const Route = createFileRoute("/language")({
  head: () => ({
    meta: [
      { title: "Select Language — QuickPress Captain" },
      {
        name: "description",
        content: "Select your preferred language for QuickPress Captain",
      },
    ],
  }),
  component: CaptainLanguageRoute,
});

function CaptainLanguageRoute() {
  const navigate = useNavigate();
  const router = useRouter();
  const { confirmLanguageSelection, language } = useLanguage();

  const handleDone = (allowBack: boolean) => {
    confirmLanguageSelection(language);
    const sess: any = readSession("rider") || readSession();
    const hasAuth = Boolean(sess && (sess.token || sess.accessToken));
    const tsrIdx =
      typeof window !== "undefined"
        ? (window.history.state as { __TSR_index?: unknown } | null)?.__TSR_index
        : 0;
    const canGoBackSafely =
      allowBack &&
      typeof window !== "undefined" &&
      typeof router.history?.canGoBack === "function" &&
      router.history.canGoBack() &&
      typeof tsrIdx === "number" &&
      tsrIdx > 0;

    if (canGoBackSafely) {
      window.history.back();
    } else if (hasAuth) {
      if (isRiderApproved(sess)) {
        navigate({ to: "/dashboard", replace: true });
      } else if (isRiderOnboarded(sess)) {
        navigate({ to: "/verification", replace: true });
      } else {
        navigate({ to: "/registration", replace: true });
      }
    } else {
      navigate({ to: "/auth", replace: true });
    }
  };

  return (
    <CaptainLanguageSelector
      onBack={() => handleDone(true)}
      onProceed={() => handleDone(false)}
    />
  );
}
