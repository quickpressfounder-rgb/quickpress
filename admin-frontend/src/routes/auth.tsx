import { createFileRoute, redirect } from "@tanstack/react-router";
import { StaffLoginCard } from "../components/auth/StaffLoginCard";
import { readSession, sessionExpiresAt } from "../api/core/session-store";
import { adminHead } from "../lib/head";
import { getDefaultRouteForAccount } from "../lib/rbac";

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: typeof search["redirect"] === "string" ? search["redirect"] : undefined,
    error: typeof search["error"] === "string" ? search["error"] : undefined,
  }),
  beforeLoad: () => {
    if (typeof window === "undefined") return;
    const session = readSession("admin");
    const expiresAt = sessionExpiresAt("admin");
    const expired = typeof expiresAt === "number" && expiresAt <= Date.now();
    if (session?.token && !expired) {
      const target = getDefaultRouteForAccount(session.account);
      if (target && target !== "/auth") {
        throw redirect({ to: target as any });
      }
    }
  },
  ssr: false,
  head: () =>
    adminHead(
      "Staff Sign In",
      "Sign in with your enrolled QuickPress staff email via Email OTP, Google Sign-In, or Password + 2FA."
    ),
  component: StaffAuthPage,
});

function StaffAuthPage() {
  const search = Route.useSearch();

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#fafafa] px-4 py-10 text-[#171717]">
      <div className="w-full max-w-md rounded-2xl border border-[#e5e5e5] bg-white p-8 shadow-sm">
        <div className="mx-auto mb-4 flex size-11 items-center justify-center rounded-xl border border-[#286cf0]/20 bg-[#286cf0]/10 font-bold text-base text-[#286cf0]">
          QP
        </div>
        <h1 className="text-center text-lg font-bold tracking-tight text-[#171717]">
          QuickPress Operations Console
        </h1>
        <p className="mt-1 text-center text-xs text-[#717680]">
          Enter your enrolled staff email to access assigned modules and territory hubs.
        </p>

        {search.error ? (
          <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#eb4137]">
            {search.error}
          </p>
        ) : null}

        <StaffLoginCard
          {...(search.redirect ? { redirectTo: search.redirect } : {})}
          defaultMessage="New staff members can sign in immediately using their registered email OTP or Google account."
        />
      </div>
    </div>
  );
}
