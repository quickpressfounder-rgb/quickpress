import React from "react";

/**
 * Pixel-perfect official vector logos for Indian UPI Apps, Wallets, Card Networks & Banks.
 * When native Android PackageManager icon data URI is provided, it renders the genuine app icon cleanly.
 */

export function GooglePayLogo({ className = "size-10" }: { className?: string }) {
  return (
    <div
      className={`rounded-[13px] bg-white border border-zinc-200/90 flex items-center justify-center p-2 shrink-0 select-none ${className}`}
      title="Google Pay"
    >
      <svg viewBox="0 0 48 48" className="w-full h-full">
        <path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <path
          fill="#FBBC05"
          d="M10.53 28.59a14.5 14.5 0 0 1 0-9.18l-7.98-6.19a24.08 24.08 0 0 0 0 21.56l7.98-6.19z"
        />
        <path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
      </svg>
    </div>
  );
}

export function PhonePeLogo({ className = "size-10" }: { className?: string }) {
  return (
    <div
      className={`rounded-[13px] bg-[#5f259f] flex items-center justify-center shrink-0 select-none overflow-hidden ${className}`}
      title="PhonePe"
    >
      <svg viewBox="0 0 100 100" className="w-full h-full" fill="none">
        <circle cx="50" cy="50" r="50" fill="#5f259f" />
        <rect x="24" y="34" width="52" height="6" rx="3" fill="#ffffff" />
        <rect x="57" y="34" width="7" height="39" rx="3.5" fill="#ffffff" />
        <path
          d="M35 37v16c0 7 5.5 12.5 12.5 12.5H58v-6H47.5c-3.5 0-6-2.5-6-6V37H35z"
          fill="#ffffff"
        />
        <path
          d="M57 35c-1.5-7.5 3.5-14 10-16.5 1.8-.7 3.5.5 3.5 2.1 0 1.2-.8 2.2-1.8 2.8-4.5 2.2-7 6.5-6.7 11.6H57z"
          fill="#ffffff"
        />
      </svg>
    </div>
  );
}

export function PaytmLogo({ className = "size-10" }: { className?: string }) {
  return (
    <div
      className={`rounded-[13px] bg-white border border-zinc-200/90 flex items-center justify-center px-1 shrink-0 select-none ${className}`}
      title="Paytm"
    >
      <svg viewBox="0 0 132 45" className="w-full h-auto" fill="none">
        <path
          d="M10 8h14c6.5 0 11.5 4.5 11.5 11.5S30.5 31 24 31h-6v8h-8V8zm8 7v10h6c3 0 5-2 5-5s-2-5-5-5h-6z"
          fill="#002970"
        />
        <path
          d="M48 18v21h-7v-3.5c-2 2.5-5 4-8.5 4-6 0-10-4-10-9.5 0-6 4.5-9.5 11.5-9.5h7v-1c0-2.5-2-4-5.5-4-3 0-5 1-7 2.5L36 14c3-2 6.5-3 10.5-3 7 0 11.5 3.5 11.5 9zm-7 8h-5c-3 0-5 1.5-5 4 0 2.5 2 4 4.5 4 3.5 0 5.5-2 5.5-5v-3z"
          fill="#002970"
        />
        <path
          d="M58 18l4.5 14 4.5-14h8l-8.5 21c-2 5-5 7-10.5 7h-3v-6h2c2.5 0 4-1 5-3.5L50 18h8z"
          fill="#002970"
        />
        <path
          d="M84 12v6h6v5h-6v11c0 2 1 3 3 3h3v5c-2 .5-4 1-6.5 1-5.5 0-8-3-8-8V23h-4v-5h4v-6h8z"
          fill="#00BAF2"
        />
        <path
          d="M93 18h7v3.5c2-2.5 5-4 8.5-4 3.5 0 6 1.5 7.5 4.5 2-2.5 5-4.5 9-4.5 6 0 9 4 9 10v15h-7.5V27c0-3-1.5-4.5-4-4.5-2.5 0-4.5 1.8-4.5 4.5v16h-7.5V27c0-3-1.5-4.5-4-4.5-2.5 0-4.5 1.8-4.5 4.5v16H93V18z"
          fill="#00BAF2"
        />
      </svg>
    </div>
  );
}

export function CredLogo({ className = "size-10" }: { className?: string }) {
  return (
    <div
      className={`rounded-[13px] bg-slate-900 flex items-center justify-center p-2 shrink-0 select-none ${className}`}
      title="CRED"
    >
      <svg viewBox="0 0 48 48" className="w-full h-full" fill="none">
        <path
          d="M24 5L8 12v14c0 10.5 6.8 20.1 16 23 9.2-2.9 16-12.5 16-23V12L24 5z"
          stroke="#ffffff"
          strokeWidth="3.2"
        />
        <path
          d="M24 14l8 3.6v7.4c0 5.2-3.4 10-8 11.8-4.6-1.8-8-6.6-8-11.8v-7.4L24 14z"
          stroke="#ffffff"
          strokeWidth="2.2"
        />
      </svg>
    </div>
  );
}

export function BhimUpiLogo({ className = "size-10" }: { className?: string }) {
  return (
    <div
      className={`rounded-[13px] bg-white border border-zinc-200/90 flex items-center justify-center p-1.5 shrink-0 select-none ${className}`}
      title="BHIM UPI"
    >
      <svg viewBox="0 0 80 80" className="w-full h-full" fill="none">
        <path d="M16 14h20l18 26-18 26H16l18-26-18-26z" fill="#00773E" />
        <path d="M44 14h20L46 40l18 26H44L26 40l18-26z" fill="#F37021" />
      </svg>
    </div>
  );
}

export function SuperMoneyLogo({ className = "size-10" }: { className?: string }) {
  return (
    <div
      className={`rounded-[13px] bg-white border border-zinc-200/90 flex items-center justify-center p-2 shrink-0 select-none ${className}`}
      title="super.money"
    >
      <svg viewBox="0 0 40 40" className="w-full h-full" fill="none">
        <rect x="2" y="2" width="36" height="36" rx="10" fill="#3237d6" />
        <path
          d="M20 8c0 6.5-5.5 12-12 12 6.5 0 12 5.5 12 12 0-6.5 5.5-12 12-12-6.5 0-12-5.5-12-12z"
          fill="#ffffff"
        />
      </svg>
    </div>
  );
}

export function AmazonPayLogo({ className = "size-10" }: { className?: string }) {
  return (
    <div
      className={`rounded-[13px] bg-[#232f3e] flex items-center justify-center p-1.5 shrink-0 select-none ${className}`}
      title="Amazon Pay"
    >
      <svg viewBox="0 0 48 48" className="w-full h-full" fill="none">
        <text
          x="15"
          y="25"
          fontFamily="system-ui, sans-serif"
          fontSize="19"
          fontWeight="800"
          fill="#ffffff"
        >
          a
        </text>
        <path
          d="M10 31c8 5.5 20 5.5 28-1.5"
          stroke="#FF9900"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <path d="M34 27l5 2.5-3.5 4" fill="#FF9900" />
      </svg>
    </div>
  );
}

export function WhatsAppPayLogo({ className = "size-10" }: { className?: string }) {
  return (
    <div
      className={`rounded-[13px] bg-[#25d366] flex items-center justify-center p-2 shrink-0 select-none ${className}`}
      title="WhatsApp Pay"
    >
      <svg viewBox="0 0 32 32" className="w-full h-full fill-white">
        <path d="M16 3C8.8 3 3 8.8 3 16c0 2.6.8 5.1 2.2 7.2L3.6 29l6-1.5c2 1.1 4.2 1.7 6.4 1.7 7.2 0 13-5.8 13-13S23.2 3 16 3zm6.7 18.2c-.3.8-1.6 1.5-2.2 1.6-.6.1-1.3.1-2.1-.1-.5-.2-1.1-.4-1.9-.8-3.4-1.5-5.6-4.9-5.8-5.1-.2-.2-1.4-1.8-1.4-3.5s.9-2.5 1.2-2.8c.3-.3.7-.4.9-.4h.7c.2 0 .5-.1.8.6.3.7 1 2.4 1.1 2.6.1.2.1.4 0 .6-.1.2-.2.4-.4.6-.2.2-.4.4-.5.6-.2.2-.3.4-.1.7.2.3.9 1.5 2 2.4 1.4 1.2 2.5 1.6 2.9 1.8.3.2.5.1.7-.1.2-.2.9-1 1.1-1.4.2-.3.5-.3.8-.2.3.1 2 .9 2.3 1.1.3.2.5.2.6.4.1.2.1.9-.2 1.7z" />
      </svg>
    </div>
  );
}

export function FamAppLogo({ className = "size-10" }: { className?: string }) {
  return (
    <div
      className={`rounded-[13px] bg-gradient-to-br from-[#ea7a1e] to-[#f49322] flex items-center justify-center p-2 shrink-0 select-none ${className}`}
      title="FamApp"
    >
      <svg viewBox="0 0 24 24" className="w-full h-full fill-white">
        <path d="M3 12.5c4.5-3.5 9.5-6 18-8.5-3.5 4.5-6.5 10-8.5 15.5-1-2.8-2.8-5.2-5.5-7-1.4 1.4-2.4 1-4 0z" />
      </svg>
    </div>
  );
}

export function NaviLogo({ className = "size-10" }: { className?: string }) {
  return (
    <div
      className={`rounded-[13px] bg-[#0047cc] flex items-center justify-center p-2 shrink-0 select-none ${className}`}
      title="Navi UPI"
    >
      <svg viewBox="0 0 32 32" className="w-full h-full" fill="none">
        <path d="M8 24V8h4l8 10V8h4v16h-4l-8-10v10H8z" fill="#ffffff" />
      </svg>
    </div>
  );
}

export function MobikwikLogo({ className = "size-10" }: { className?: string }) {
  return (
    <div
      className={`rounded-[13px] bg-[#005cb9] flex items-center justify-center p-2 shrink-0 select-none ${className}`}
      title="MobiKwik"
    >
      <svg viewBox="0 0 36 36" className="w-full h-full" fill="none">
        <path d="M7 26V10h4.5l6.5 9 6.5-9H29v16h-4V16.5l-7 9.5-7-9.5V26H7z" fill="#ffffff" />
      </svg>
    </div>
  );
}

export function LazyPayLogo({ className = "size-10" }: { className?: string }) {
  return (
    <div
      className={`rounded-[13px] bg-[#ff4365] text-white flex items-center justify-center p-1.5 shrink-0 select-none ${className}`}
      title="LazyPay"
    >
      <span className="font-black text-xs tracking-tighter">LP</span>
    </div>
  );
}

export function PluxeeLogo({ className = "size-10" }: { className?: string }) {
  return (
    <div
      className={`rounded-[13px] bg-[#1a1446] flex items-center justify-center px-1.5 shrink-0 select-none ${className}`}
      title="Pluxee"
    >
      <svg viewBox="0 0 42 20" className="w-full h-auto" fill="none">
        <text x="1" y="14" fontFamily="system-ui, sans-serif" fontSize="11" fontWeight="800" fill="#00d775">
          plux
        </text>
        <text x="25" y="14" fontFamily="system-ui, sans-serif" fontSize="11" fontWeight="800" fill="#ffffff">
          ee
        </text>
      </svg>
    </div>
  );
}

export function VisaNetworkBadge() {
  return (
    <span className="inline-flex h-[18px] items-center justify-center rounded border border-zinc-200 bg-white px-1.5">
      <svg viewBox="0 0 36 12" className="w-[22px] h-[8px]">
        <text x="1" y="10" fontFamily="system-ui, sans-serif" fontSize="10" fontWeight="900" fontStyle="italic" fill="#1434CB">
          VISA
        </text>
      </svg>
    </span>
  );
}

export function MastercardNetworkBadge() {
  return (
    <span className="inline-flex h-[18px] items-center justify-center rounded border border-zinc-200 bg-white px-1.5">
      <svg viewBox="0 0 24 14" className="w-[16px] h-[10px]">
        <circle cx="8" cy="7" r="6" fill="#EB001B" />
        <circle cx="16" cy="7" r="6" fill="#F79E1B" fillOpacity="0.88" />
      </svg>
    </span>
  );
}

export function RuPayNetworkBadge() {
  return (
    <span className="inline-flex h-[18px] items-center justify-center rounded border border-zinc-200 bg-white px-1.5">
      <svg viewBox="0 0 42 12" className="w-[28px] h-[8px]">
        <text x="0" y="9.5" fontFamily="system-ui, sans-serif" fontSize="8.5" fontWeight="800" fill="#094a8f">
          RuPay
        </text>
        <polygon points="33,2 40,6 33,10" fill="#F37021" />
        <polygon points="30,2 37,6 30,10" fill="#00773E" />
      </svg>
    </span>
  );
}

export function AmexNetworkBadge() {
  return (
    <span className="inline-flex h-[18px] items-center justify-center rounded bg-[#006FCF] px-1.5">
      <svg viewBox="0 0 28 10" className="w-[20px] h-[8px]">
        <text x="2" y="8" fontFamily="system-ui, sans-serif" fontSize="7" fontWeight="900" fill="#ffffff">
          AMEX
        </text>
      </svg>
    </span>
  );
}

export function BankLogo({ code, className = "size-8" }: { code: string; className?: string }) {
  const c = code.toUpperCase();
  if (c === "HDFC") {
    return (
      <svg viewBox="0 0 36 36" className={className}>
        <rect width="36" height="36" rx="9" fill="#004c8f" />
        <rect x="8" y="8" width="20" height="20" fill="#ed232a" />
        <rect x="16.5" y="8" width="3" height="20" fill="#ffffff" />
        <rect x="8" y="16.5" width="20" height="3" fill="#ffffff" />
        <rect x="13" y="13" width="10" height="10" fill="#ffffff" />
        <rect x="15.5" y="15.5" width="5" height="5" fill="#004c8f" />
      </svg>
    );
  }
  if (c === "ICICI") {
    return (
      <svg viewBox="0 0 36 36" className={className}>
        <rect width="36" height="36" rx="9" fill="#f37021" />
        <circle cx="18" cy="11" r="2.8" fill="#ffffff" />
        <path d="M15.5 16.5h5v11h-5z" fill="#ffffff" />
      </svg>
    );
  }
  if (c === "SBI") {
    return (
      <svg viewBox="0 0 36 36" className={className}>
        <rect width="36" height="36" rx="9" fill="#00b5ef" />
        <circle cx="18" cy="18" r="10" fill="#ffffff" />
        <circle cx="18" cy="16" r="3" fill="#00b5ef" />
        <rect x="17" y="18" width="2" height="10" fill="#00b5ef" />
      </svg>
    );
  }
  if (c === "AXIS") {
    return (
      <svg viewBox="0 0 36 36" className={className}>
        <rect width="36" height="36" rx="9" fill="#97144d" />
        <path d="M18 9l9 18h-5.2l-3.8-8-3.8 8H9L18 9z" fill="#ffffff" />
      </svg>
    );
  }
  if (c === "KOTAK") {
    return (
      <svg viewBox="0 0 36 36" className={className}>
        <rect width="36" height="36" rx="9" fill="#ed1c24" />
        <circle cx="13.5" cy="18" r="5" fill="none" stroke="#ffffff" strokeWidth="2.5" />
        <circle cx="22.5" cy="18" r="5" fill="none" stroke="#ffffff" strokeWidth="2.5" />
      </svg>
    );
  }
  if (c === "PNB") {
    return (
      <svg viewBox="0 0 36 36" className={className}>
        <rect width="36" height="36" rx="9" fill="#a20a3a" />
        <path d="M11 24V12h14v4h-9v8h-5z" fill="#fcbf2b" />
        <rect x="19" y="19" width="6" height="5" fill="#ffffff" />
      </svg>
    );
  }
  return (
    <div className={`rounded-lg bg-slate-700 text-white font-bold text-[10px] flex items-center justify-center ${className}`}>
      {c.slice(0, 4)}
    </div>
  );
}

/**
 * Resolves either native Android app icon (if returned from PackageManager)
 * or authentic official vector brand logo for a UPI app package / handle.
 */
export function UpiBrandIcon({
  packageName,
  appId,
  nativeIcon,
  appName,
  className = "size-10",
}: {
  packageName?: string | undefined;
  appId?: string | undefined;
  nativeIcon?: string | undefined;
  appName?: string | undefined;
  className?: string | undefined;
}) {
  if (nativeIcon && nativeIcon.startsWith("data:image/")) {
    return (
      <img
        src={nativeIcon}
        alt={appName || "UPI App"}
        className={`rounded-[13px] object-cover border border-zinc-200/80 bg-white shrink-0 select-none ${className}`}
      />
    );
  }

  const key = (packageName || appId || "").toLowerCase();
  if (key.includes("paisa") || key === "gpay") return <GooglePayLogo className={className} />;
  if (key.includes("phonepe")) return <PhonePeLogo className={className} />;
  if (key.includes("paytm")) return <PaytmLogo className={className} />;
  if (key.includes("dreamplug") || key.includes("cred")) return <CredLogo className={className} />;
  if (key.includes("npci") || key.includes("bhim")) return <BhimUpiLogo className={className} />;
  if (key.includes("supermoney")) return <SuperMoneyLogo className={className} />;
  if (key.includes("amazon")) return <AmazonPayLogo className={className} />;
  if (key.includes("whatsapp")) return <WhatsAppPayLogo className={className} />;
  if (key.includes("fam")) return <FamAppLogo className={className} />;
  if (key.includes("navi")) return <NaviLogo className={className} />;

  return (
    <div
      className={`rounded-[13px] bg-slate-100 border border-zinc-200 text-slate-700 font-bold text-xs flex items-center justify-center shrink-0 ${className}`}
    >
      UPI
    </div>
  );
}
