import { apiUrl } from "@/utils/api";

export interface SupportChannels {
  dialUri: string;
  whatsappBaseUri: string;
}

/** Fetch backend-managed support phone and WhatsApp URIs without bundling raw digits. */
export async function fetchSupportChannels(): Promise<SupportChannels | null> {
  try {
    const res = await fetch(apiUrl("/api/public/support-contact"));
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.dialUri && !data?.whatsappBaseUri) return null;
    return {
      dialUri: data.dialUri || "",
      whatsappBaseUri: data.whatsappBaseUri || "",
    };
  } catch {
    return null;
  }
}

/** Dial support helpline resolved from backend (pre-fetched or live fallback). */
export async function dialSupportHelpline(cached?: SupportChannels | null): Promise<SupportChannels | null> {
  if (cached?.dialUri) {
    window.location.href = cached.dialUri;
    return cached;
  }
  const fresh = await fetchSupportChannels();
  if (fresh?.dialUri) {
    window.location.href = fresh.dialUri;
    return fresh;
  }
  window.location.href = apiUrl("/api/public/support-contact/dial?channel=call");
  return null;
}

/** Open WhatsApp support chat resolved from backend with prefilled message. */
export async function openSupportWhatsApp(
  prefillText: string,
  cached?: SupportChannels | null
): Promise<SupportChannels | null> {
  const encoded = encodeURIComponent(prefillText);
  if (cached?.whatsappBaseUri) {
    window.open(`${cached.whatsappBaseUri}?text=${encoded}`, "_blank", "noopener,noreferrer");
    return cached;
  }
  const fresh = await fetchSupportChannels();
  if (fresh?.whatsappBaseUri) {
    window.open(`${fresh.whatsappBaseUri}?text=${encoded}`, "_blank", "noopener,noreferrer");
    return fresh;
  }
  window.open(
    apiUrl(`/api/public/support-contact/dial?channel=whatsapp&text=${encoded}`),
    "_blank",
    "noopener,noreferrer"
  );
  return null;
}

