import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";

import {
  authenticateCloudflareZeroTrust,
  ZeroTrustAccessError,
} from "../api/auth";
import { clearSession } from "../api/core/session-store";
import { ZeroTrustAccessScreen } from "../components/auth/ZeroTrustAccessScreen";
import { getDefaultRouteForAccount } from "../lib/rbac";

export const Route = createFileRoute("/")({
  ssr: false,
  component: IndexZeroTrustGate,
});

function IndexZeroTrustGate() {
  const router = useRouter();
  const [accessError, setAccessError] = useState<ZeroTrustAccessError | null>(null);

  const verifyCloudflareAccess = useCallback(
    async (devEmail?: string) => {
      setAccessError(null);
      try {
        const session = await authenticateCloudflareZeroTrust(devEmail);
        const target = getDefaultRouteForAccount(session.account);
        await router.navigate({
          to: (target && target !== "/" ? target : "/dashboard") as any,
          replace: true,
        });
      } catch (err) {
        clearSession("admin");
        if (err instanceof ZeroTrustAccessError) {
          setAccessError(err);
          return;
        }
        const message =
          err instanceof Error
            ? err.message
            : "Cloudflare Zero Trust verification failed. Please retry.";
        setAccessError(new ZeroTrustAccessError(message, 401, null));
      }
    },
    [router],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    void verifyCloudflareAccess();
  }, [verifyCloudflareAccess]);

  if (accessError) {
    return (
      <ZeroTrustAccessScreen
        status={accessError.status}
        message={accessError.message}
        verifiedEmail={accessError.verifiedEmail}
        onRetry={verifyCloudflareAccess}
      />
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#fafafa] px-4 text-[#171717]">
      <div className="w-full max-w-sm rounded-2xl border border-[#e5e5e5] bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex size-11 items-center justify-center rounded-xl border border-[#286cf0]/20 bg-[#286cf0]/10 text-[#286cf0]">
          <ShieldCheck className="size-5 animate-pulse" />
        </div>
        <h1 className="text-base font-semibold text-[#171717]">
          QuickPress Operations Console
        </h1>
        <p className="mt-1.5 text-xs text-[#717680]">
          Verifying Cloudflare Zero Trust identity &amp; loading assigned workspace...
        </p>
      </div>
    </div>
  );
}
