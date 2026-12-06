import type { ToggleStoreStatusOptions } from "@/api/partner/partner-profile-api";
import { StoreStatusControlModal } from "../layout/OfflineConfirmModal";
import { useLanguage } from "@/lib/i18n";

interface StoreStatusConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentOnline: boolean;
  onConfirm: (options?: ToggleStoreStatusOptions) => void;
  isLoading?: boolean;
}

/**
 * Shared confirmation modal wrapper for PartnerDashboardScreen and ZomatoHubView,
 * delegating directly to the unified StoreStatusControlModal while preserving pause duration/mode.
 */
export function StoreStatusConfirmModal({
  isOpen,
  onClose,
  currentOnline,
  onConfirm,
  isLoading = false,
}: StoreStatusConfirmModalProps) {
  const { t } = useLanguage();
  void t;
  return (
    <StoreStatusControlModal
      isOpen={isOpen}
      mode={currentOnline ? "offline" : "online"}
      isLoading={isLoading}
      onClose={onClose}
      onConfirmOffline={(reason, durationMinutes, pauseMode) =>
        onConfirm({
          reason,
          ...(durationMinutes !== undefined ? { durationMinutes } : {}),
          ...(pauseMode !== undefined ? { pauseMode } : {}),
        })
      }
      onConfirmOnline={() => onConfirm()}
    />
  );
}
