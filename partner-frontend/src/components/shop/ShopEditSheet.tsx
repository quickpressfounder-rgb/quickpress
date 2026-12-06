import {
  AtSign,
  Building2,
  Camera,
  FileText,
  ImageIcon,
  Loader2,
  Phone,
  Store,
  Sparkles,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { FormField, SelectField, TextAreaField } from "../PartnerFormPrimitives";
import { BUSINESS_TYPES, type ShopProfile } from "../../data/partner-shop-mock";
import { usePartnerShop, type ShopEditableFields } from "../../context/PartnerShopContext";
import { compressImage } from "../../lib/image-compression";
import { useLanguage } from "../../lib/i18n";
import { ShopSheet } from "./ShopSheet";

type Errors = Partial<Record<keyof ShopEditableFields, string>>;

export function ShopEditSheet({
  profile,
  initial,
  open = true,
  onClose,
  onSave,
}: {
  profile?: ShopProfile;
  initial?: ShopEditableFields;
  open?: boolean;
  onClose: () => void;
  onSave: (next: Partial<ShopProfile>) => Promise<void> | void;
}) {
  const { t } = useLanguage();
  const { uploadLogo, uploadBanner } = usePartnerShop();

  const baseProfile = profile || {
    name: initial?.name || "",
    description: initial?.description || "",
    contactNumber: initial?.contactNumber || "",
    email: initial?.email || "",
    gstNumber: initial?.gstNumber || "",
    businessType: initial?.businessType || "Laundromat",
    banner: "",
    bannerUrl: "",
    cover: "",
    logo: "",
    logoUrl: "",
    image: "",
  };

  const [form, setForm] = useState<ShopEditableFields>({
    name: baseProfile.name || initial?.name || "",
    description: baseProfile.description || initial?.description || "",
    contactNumber: baseProfile.contactNumber || initial?.contactNumber || "",
    email: baseProfile.email || initial?.email || "",
    gstNumber: baseProfile.gstNumber || initial?.gstNumber || "",
    businessType: baseProfile.businessType || initial?.businessType || "Laundromat",
  });

  const [bannerPreview, setBannerPreview] = useState<string>(
    baseProfile.banner || baseProfile.bannerUrl || baseProfile.cover || "",
  );
  const [logoPreview, setLogoPreview] = useState<string>(
    baseProfile.logo || baseProfile.logoUrl || baseProfile.image || "",
  );

  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errors, setErrors] = useState<Errors>({});

  const bannerInputRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setForm({
        name: baseProfile.name || initial?.name || "",
        description: baseProfile.description || initial?.description || "",
        contactNumber: baseProfile.contactNumber || initial?.contactNumber || "",
        email: baseProfile.email || initial?.email || "",
        gstNumber: baseProfile.gstNumber || initial?.gstNumber || "",
        businessType: baseProfile.businessType || initial?.businessType || "Laundromat",
      });
      setBannerPreview(baseProfile.banner || baseProfile.bannerUrl || baseProfile.cover || "");
      setLogoPreview(baseProfile.logo || baseProfile.logoUrl || baseProfile.image || "");
      setErrors({});
    }
  }, [open, profile, initial]);

  const set = <K extends keyof ShopEditableFields>(key: K, value: ShopEditableFields[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const handleBannerSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingBanner(true);
    try {
      const dataUrl = await compressImage(file, {
        maxWidth: 1600,
        maxHeight: 1000,
        quality: 0.85,
      });
      setBannerPreview(dataUrl);
      if (uploadBanner) {
        const url = await uploadBanner(dataUrl);
        setBannerPreview(url);
      }
      toast.success(t("Store banner uploaded successfully!", "Store banner uploaded successfully!"));
    } catch (err) {
      console.error("Banner upload error:", err);
      toast.error(err instanceof Error ? t(err.message, err.message) : t("Failed to upload banner", "Failed to upload banner"));
    } finally {
      setUploadingBanner(false);
      if (bannerInputRef.current) bannerInputRef.current.value = "";
    }
  };

  const handleLogoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const dataUrl = await compressImage(file, {
        maxWidth: 600,
        maxHeight: 600,
        quality: 0.85,
      });
      setLogoPreview(dataUrl);
      if (uploadLogo) {
        const url = await uploadLogo(dataUrl);
        setLogoPreview(url);
      }
      toast.success(t("Shop logo uploaded successfully!", "Shop logo uploaded successfully!"));
    } catch (err) {
      console.error("Logo upload error:", err);
      toast.error(err instanceof Error ? t(err.message, err.message) : t("Failed to upload logo", "Failed to upload logo"));
    } finally {
      setUploadingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = "";
    }
  };

  const submit = async () => {
    const next: Errors = {};
    if (form.name.trim().length < 2)
      next.name = t("Shop name needs at least 2 characters", "Shop name needs at least 2 characters");
    if (form.description.trim().length > 0 && form.description.trim().length < 5)
      next.description = t("Add at least 5 characters", "Add at least 5 characters");
    if (
      form.contactNumber.trim() &&
      !/^\+?\d{10,13}$/.test(form.contactNumber.replace(/[\s-]/g, ""))
    )
      next.contactNumber = t("Enter a valid phone number", "Enter a valid phone number");
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
      next.email = t("Enter a valid email", "Enter a valid email");

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setIsSaving(true);
    try {
      await onSave({
        ...form,
        name: form.name.trim(),
        description: form.description.trim(),
        contactNumber: form.contactNumber.trim(),
        email: form.email.trim(),
        gstNumber: form.gstNumber.trim().toUpperCase(),
        ...(bannerPreview ? { banner: bannerPreview, bannerUrl: bannerPreview } : {}),
        ...(logoPreview ? { logo: logoPreview, logoUrl: logoPreview } : {}),
      });
    } catch (err) {
      toast.error(err instanceof Error ? t(err.message, err.message) : t("Failed to save changes", "Failed to save changes"));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ShopSheet
      open={open}
      title={t("Edit Shop Details", "Edit Shop Details")}
      subtitle={t(
        "Update store photos, identity & customer visible details",
        "Update store photos, identity & customer visible details"
      )}
      onClose={onClose}
      footer={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-2xl border border-zinc-200 bg-white py-3 text-xs font-bold text-zinc-700 transition-all hover:bg-zinc-50 active:scale-[0.97]"
          >
            {t("Cancel", "Cancel")}
          </button>
          <button
            type="button"
            disabled={isSaving || uploadingBanner || uploadingLogo}
            onClick={submit}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 py-3 text-xs font-black text-white shadow-sm transition-all hover:bg-emerald-700 active:scale-[0.97] disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? <Loader2 className="size-4 animate-spin" /> : null}
            <span>{isSaving ? t("Saving...", "Saving...") : t("Save Changes", "Save Changes")}</span>
          </button>
        </div>
      }
    >
      <div className="space-y-4 pb-2">
        {/* Hidden File Inputs */}
        <input
          ref={bannerInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleBannerSelect}
        />
        <input
          ref={logoInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleLogoSelect}
        />

        {/* 1. Visual Store Banner & Logo Upload Block */}
        <div className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-3.5 shadow-2xs">
          <label className="block text-[11px] font-black uppercase tracking-wider text-zinc-700">
            {t("Store Banner & Logo", "Store Banner & Logo")}
          </label>
          <p className="mt-0.5 text-[11px] font-medium text-zinc-500">
            {t(
              "These will be shown to customers on the Customer App storefront",
              "These will be shown to customers on the Customer App storefront"
            )}
          </p>

          {/* Banner Box */}
          <div className="relative mt-2.5 h-28 w-full overflow-hidden rounded-2xl border border-zinc-200 bg-linear-to-r from-amber-100 via-amber-50 to-orange-100 shadow-inner">
            {bannerPreview ? (
              <img
                src={bannerPreview}
                alt={t("Store Banner", "Store Banner")}
                className="size-full object-cover"
              />
            ) : (
              <div className="flex size-full flex-col items-center justify-center text-zinc-400">
                <ImageIcon className="size-6 opacity-60" />
                <span className="mt-1 text-[10px] font-bold">
                  {t("No Banner Selected", "No Banner Selected")}
                </span>
              </div>
            )}

            {/* Change Banner Button */}
            <button
              type="button"
              disabled={uploadingBanner}
              onClick={() => bannerInputRef.current?.click()}
              className="absolute right-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full bg-white/95 border border-zinc-200/80 px-3 py-1.5 text-[10px] font-black text-zinc-900 shadow-xs transition-all hover:bg-white active:scale-95 disabled:opacity-50 cursor-pointer"
            >
              {uploadingBanner ? (
                <Loader2 className="size-3 animate-spin text-emerald-600" />
              ) : (
                <Camera className="size-3 text-emerald-600" />
              )}
              <span>
                {uploadingBanner
                  ? t("Uploading...", "Uploading...")
                  : bannerPreview
                    ? t("Change Banner", "Change Banner")
                    : t("Upload Banner", "Upload Banner")}
              </span>
            </button>

            {/* Logo Avatar Overlap */}
            <div className="absolute -bottom-1 left-3">
              <div className="relative">
                <div className="flex size-14 items-center justify-center overflow-hidden rounded-2xl border-2 border-white bg-white shadow-md">
                  {logoPreview ? (
                    <img
                      src={logoPreview}
                      alt={t("Shop Logo", "Shop Logo")}
                      className="size-full object-cover"
                    />
                  ) : (
                    <Store className="size-6 text-amber-800" />
                  )}
                </div>

                <button
                  type="button"
                  disabled={uploadingLogo}
                  onClick={() => logoInputRef.current?.click()}
                  title={t("Change Shop Logo", "Change Shop Logo")}
                  className="absolute -bottom-1 -right-1 flex size-6 items-center justify-center rounded-full bg-amber-400 text-zinc-950 shadow-md ring-2 ring-white transition-all hover:bg-amber-300 active:scale-90 disabled:opacity-50"
                >
                  {uploadingLogo ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <Camera className="size-3" strokeWidth={2.5} />
                  )}
                </button>
              </div>
            </div>
          </div>

          <p className="mt-2 text-right text-[10px] font-semibold text-zinc-400">
            {t("Recommended: 1600x600 for Banner, 500x500 for Logo", "Recommended: 1600x600 for Banner, 500x500 for Logo")}
          </p>
        </div>

        {/* 2. Form Fields */}
        <FormField
          id="shop-name"
          label={t("Shop Name", "Shop Name")}
          icon={Store}
          value={form.name}
          error={errors.name}
          placeholder={t("e.g. Shree Krishna Laundry", "e.g. Shree Krishna Laundry")}
          onChange={(event) => set("name", event.target.value)}
        />
        <TextAreaField
          id="shop-description"
          label={t("Description", "Description")}
          value={form.description}
          error={errors.description}
          placeholder={t(
            "Tell customers what makes your shop different (e.g. 100% Eco-friendly, German Steam Press)",
            "Tell customers what makes your shop different (e.g. 100% Eco-friendly, German Steam Press)"
          )}
          onChange={(value: string) => set("description", value)}
        />
        <FormField
          id="shop-contact"
          label={t("Contact Number", "Contact Number")}
          icon={Phone}
          prefix="+91"
          inputMode="numeric"
          value={form.contactNumber}
          error={errors.contactNumber}
          placeholder={t("10-digit mobile number", "10-digit mobile number")}
          onChange={(event) => set("contactNumber", event.target.value)}
        />
        <FormField
          id="shop-email"
          label={t("Email", "Email")}
          icon={AtSign}
          type="email"
          value={form.email}
          error={errors.email}
          placeholder={t("partner@quickpress.in", "partner@quickpress.in")}
          onChange={(event) => set("email", event.target.value)}
        />
        <FormField
          id="shop-gst"
          label={t("GST Number", "GST Number")}
          icon={FileText}
          value={form.gstNumber}
          error={errors.gstNumber}
          hint={t("15-character GSTIN (Optional)", "15-character GSTIN (Optional)")}
          placeholder="07AAAAA0000A1Z5"
          onChange={(event) => set("gstNumber", event.target.value)}
        />
        <SelectField
          id="shop-business-type"
          label={t("Business Type", "Business Type")}
          icon={Building2}
          value={form.businessType}
          error={errors.businessType}
          placeholder={t("Select an option", "Select an option")}
          options={BUSINESS_TYPES}
          onChange={(value) => set("businessType", value)}
        />
      </div>
    </ShopSheet>
  );
}
