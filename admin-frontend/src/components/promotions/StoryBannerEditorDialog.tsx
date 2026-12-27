import { useEffect, useState } from "react";
import {
  Check,
  Crop,
  ExternalLink,
  Gift,
  Globe,
  Link2,
  Megaphone,
  Plus,
  Smartphone,
  Tag,
  Trash2,
  Truck,
} from "lucide-react";

import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import type { AdminBanner, AdminStory } from "@/api/promotions";
import { ThumbnailCropDialog } from "./ThumbnailCropDialog";

const STORY_ICON_OPTIONS = [
  { key: "megaphone", label: "Announcement" },
  { key: "gift", label: "Reward / Offer" },
  { key: "truck", label: "Captain / Fleet" },
  { key: "tag", label: "Pricing / Plan" },
  { key: "globe", label: "Web Link" },
];

export function StoryVisualIcon({
  iconKey,
  className = "size-5 text-[#286cf0]",
}: {
  iconKey?: string;
  className?: string;
}) {
  const clean = String(iconKey || "").toLowerCase();
  if (clean === "gift") return <Gift className={className} />;
  if (clean === "truck") return <Truck className={className} />;
  if (clean === "tag") return <Tag className={className} />;
  if (clean === "globe") return <Globe className={className} />;
  return <Megaphone className={className} />;
}

export function StoryEditorDialog({
  open,
  initialStory,
  onClose,
  onSave,
}: {
  open: boolean;
  initialStory: Partial<AdminStory> | null;
  onClose: () => void;
  onSave: (story: Partial<AdminStory>) => Promise<void>;
}) {
  const [draft, setDraft] = useState<Partial<AdminStory>>({});
  const [saving, setSaving] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);

  useEffect(() => {
    if (open && initialStory) {
      setDraft({ ...initialStory });
    }
  }, [open, initialStory]);

  const handleSubmit = async () => {
    setSaving(true);
    try {
      await onSave(draft);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : null)}>
        <DialogContent className="sm:max-w-[960px] max-h-[92vh] overflow-y-auto bg-white border-[#e5e5e5]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#171717]">
              <Megaphone className="size-4 text-[#286cf0]" />
              <span>{draft._id || draft.id ? "Edit App Story" : "Create App Story"}</span>
            </DialogTitle>
          </DialogHeader>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
            {/* LEFT: Story Fields */}
            <div className="lg:col-span-7 space-y-4 text-xs">
              <div>
                <label className="font-medium text-[#171717] block mb-1">Story Headline *</label>
                <Input
                  value={draft.title || ""}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  placeholder="e.g. Zero Commission Captain Weeks"
                  className="h-9 border-[#d5d7da] bg-white text-xs"
                />
              </div>

              <div>
                <label className="font-medium text-[#171717] block mb-1">Tagline / Subtitle</label>
                <Input
                  value={draft.tagline || ""}
                  onChange={(e) => setDraft({ ...draft, tagline: e.target.value })}
                  placeholder="Concise 1-line summary shown in the app card"
                  className="h-9 border-[#d5d7da] bg-white text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-medium text-[#171717] block mb-1">Badge Label</label>
                  <Input
                    value={draft.badge || ""}
                    onChange={(e) => setDraft({ ...draft, badge: e.target.value })}
                    placeholder="FEATURED"
                    className="h-9 border-[#d5d7da] bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="font-medium text-[#171717] block mb-1">Fallback Icon</label>
                  <Select
                    value={STORY_ICON_OPTIONS.some((o) => o.key === draft.icon) ? (draft.icon || "megaphone") : "megaphone"}
                    onValueChange={(val) => setDraft({ ...draft, icon: val })}
                  >
                    <SelectTrigger className="h-9 border-[#d5d7da] bg-white text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STORY_ICON_OPTIONS.map((opt) => (
                        <SelectItem key={opt.key} value={opt.key}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="font-medium text-[#171717] block mb-1">Priority Order</label>
                  <Input
                    type="number"
                    min={1}
                    value={draft.priority ?? 1}
                    onChange={(e) => setDraft({ ...draft, priority: Number(e.target.value || 1) })}
                    className="h-9 border-[#d5d7da] bg-white text-xs"
                  />
                </div>
              </div>

              {/* Thumbnail Image Upload & Crop */}
              <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-medium text-[#171717]">Story Cover / Thumbnail Image</label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setCropOpen(true)}
                    className="h-7 border-[#286cf0]/40 bg-white text-xs font-medium text-[#286cf0]"
                  >
                    <Crop className="size-3.5 mr-1" />
                    Upload &amp; Crop Thumbnail
                  </Button>
                </div>
                <Input
                  value={draft.imageUrl || ""}
                  onChange={(e) => setDraft({ ...draft, imageUrl: e.target.value })}
                  placeholder="https://res.cloudinary.com/... (or use Upload & Crop)"
                  className="h-8 border-[#d5d7da] bg-white text-xs font-mono"
                />
              </div>

              {/* Destination & Action Links */}
              <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 font-medium text-[#171717]">
                  <Link2 className="size-3.5 text-[#286cf0]" />
                  <span>Action Link &amp; CTA Button</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <Select
                    value={draft.actionType || "external_link"}
                    onValueChange={(val) =>
                      setDraft({ ...draft, actionType: val as AdminStory["actionType"] })
                    }
                  >
                    <SelectTrigger className="h-8 border-[#d5d7da] bg-white text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="google_form">Google Form Link</SelectItem>
                      <SelectItem value="external_link">External Website URL</SelectItem>
                      <SelectItem value="internal_route">In-App Screen Route</SelectItem>
                      <SelectItem value="share">Native Share Sheet</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    value={draft.ctaText || ""}
                    onChange={(e) => setDraft({ ...draft, ctaText: e.target.value })}
                    placeholder="Button text, e.g. Open Form"
                    className="h-8 border-[#d5d7da] bg-white text-xs"
                  />
                </div>
                <Input
                  value={draft.ctaAction || ""}
                  onChange={(e) => setDraft({ ...draft, ctaAction: e.target.value })}
                  placeholder="https://forms.google.com/... or /wallet"
                  className="h-8 border-[#d5d7da] bg-white text-xs font-mono"
                />
              </div>

              {/* Highlights List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-medium text-[#171717]">Bullet Highlights</label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        points: [...(draft.points || []), "New benefit detail"],
                      })
                    }
                    className="h-7 border-[#d5d7da] bg-white text-xs"
                  >
                    <Plus className="size-3 mr-1" />
                    Add Bullet
                  </Button>
                </div>
                <div className="space-y-1.5">
                  {(draft.points || []).map((pt, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <Input
                        value={pt}
                        onChange={(e) => {
                          const next = [...(draft.points || [])];
                          next[idx] = e.target.value;
                          setDraft({ ...draft, points: next });
                        }}
                        className="h-8 border-[#d5d7da] bg-white text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const next = [...(draft.points || [])];
                          next.splice(idx, 1);
                          setDraft({ ...draft, points: next });
                        }}
                        className="h-8 px-2 border-[#d5d7da] text-[#717680] hover:text-[#eb4137]"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div>
                  <label className="font-medium text-[#171717] block mb-1">Target Audience</label>
                  <Select
                    value={draft.audience || "riders"}
                    onValueChange={(val) =>
                      setDraft({ ...draft, audience: val as AdminStory["audience"] })
                    }
                  >
                    <SelectTrigger className="h-9 border-[#d5d7da] bg-white text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="riders">Riders (Captains App)</SelectItem>
                      <SelectItem value="customers">Customers App</SelectItem>
                      <SelectItem value="partners">Partner Store App</SelectItem>
                      <SelectItem value="all">Platform Wide</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <label className="flex items-center gap-2 pt-4 font-medium text-[#171717] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.isActive !== false}
                    onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })}
                    className="size-4 accent-[#286cf0]"
                  />
                  <span>Publish Active in App</span>
                </label>
              </div>
            </div>

            {/* RIGHT: Live Mobile Story Card Preview */}
            <div className="lg:col-span-5">
              <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 space-y-3 sticky top-2">
                <div className="flex items-center justify-between text-xs text-[#717680]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#171717]">
                    <Smartphone className="size-3.5 text-[#286cf0]" />
                    Live App Card Preview
                  </span>
                  <span className="uppercase text-[10px] font-semibold">
                    {draft.audience || "riders"}
                  </span>
                </div>

                <div className="rounded-2xl border border-[#e5e5e5] bg-white p-5 space-y-4 shadow-xs">
                  <div className="flex items-center justify-between">
                    <span className="rounded-full bg-[#286cf0]/10 border border-[#286cf0]/20 px-2.5 py-0.5 text-[10px] font-semibold text-[#286cf0] uppercase">
                      {draft.badge || "FEATURED"}
                    </span>
                    <span className="text-[11px] text-[#717680]">#{draft.priority ?? 1}</span>
                  </div>

                  {draft.imageUrl ? (
                    <img
                      src={draft.imageUrl}
                      alt={draft.title || "Story thumbnail"}
                      className="w-full h-44 rounded-xl object-cover border border-[#e5e5e5]"
                    />
                  ) : (
                    <div className="w-full h-28 rounded-xl border border-[#e5e5e5] bg-[#fafafa] flex items-center justify-center">
                      <StoryVisualIcon iconKey={draft.icon || "megaphone"} className="size-9 text-[#286cf0]" />
                    </div>
                  )}

                  <div className="space-y-1">
                    <h4 className="text-base font-semibold text-[#171717]">
                      {draft.title || "Story Headline"}
                    </h4>
                    <p className="text-xs text-[#717680]">
                      {draft.tagline || "Subtitle will appear cleanly below headline"}
                    </p>
                  </div>

                  {(draft.points || []).length > 0 ? (
                    <ul className="space-y-1.5 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 text-xs text-[#171717]">
                      {(draft.points || []).map((pt, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <Check className="size-3.5 text-[#00a85b] mt-0.5 shrink-0" />
                          <span>{pt}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  <div className="rounded-xl bg-[#286cf0] py-2.5 px-4 text-center text-xs font-semibold text-white">
                    {draft.ctaText || "Learn More"}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#e5e5e5]">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving || !draft.title?.trim()}
              onClick={() => void handleSubmit()}
              className="h-8 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs font-medium"
            >
              {saving ? "Saving..." : draft._id || draft.id ? "Save Story Changes" : "Publish Story"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ThumbnailCropDialog
        open={cropOpen}
        {...(draft.imageUrl ? { initialUrl: draft.imageUrl } : {})}
        defaultAspect="4:3"
        mediaKind="promotions_story"
        title="Crop Story Visual"
        onClose={() => setCropOpen(false)}
        onCropped={(url) => setDraft((prev) => ({ ...prev, imageUrl: url }))}
      />
    </>
  );
}

export function BannerEditorDialog({
  open,
  initialBanner,
  onClose,
  onSave,
}: {
  open: boolean;
  initialBanner: Partial<AdminBanner> | null;
  onClose: () => void;
  onSave: (banner: Partial<AdminBanner>) => Promise<void>;
}) {
  const [draft, setDraft] = useState<Partial<AdminBanner>>({});
  const [saving, setSaving] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);

  useEffect(() => {
    if (open && initialBanner) {
      setDraft({ ...initialBanner });
    }
  }, [open, initialBanner]);

  const handleSubmit = async () => {
    setSaving(true);
    try {
      await onSave(draft);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : null)}>
        <DialogContent className="sm:max-w-[960px] max-h-[92vh] overflow-y-auto bg-white border-[#e5e5e5]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#171717]">
              <Gift className="size-4 text-[#286cf0]" />
              <span>
                {draft._id || draft.id ? "Edit Promotional Banner" : "Create Promotional Banner"}
              </span>
            </DialogTitle>
          </DialogHeader>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
            <div className="lg:col-span-7 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-medium text-[#171717] block mb-1">Placement / Audience</label>
                  <Select
                    value={draft.audience || "order_tracking"}
                    onValueChange={(val) =>
                      setDraft({ ...draft, audience: val as AdminBanner["audience"] })
                    }
                  >
                    <SelectTrigger className="h-9 border-[#d5d7da] bg-white text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="order_tracking">Order Tracking Card</SelectItem>
                      <SelectItem value="customers">Customer App</SelectItem>
                      <SelectItem value="riders">Captain Fleet App</SelectItem>
                      <SelectItem value="partners">Partner Store App</SelectItem>
                      <SelectItem value="all">Platform Wide</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="font-medium text-[#171717] block mb-1">Sponsor / Brand Label</label>
                  <Input
                    value={draft.sponsorName || ""}
                    onChange={(e) => setDraft({ ...draft, sponsorName: e.target.value })}
                    placeholder="QuickPress Offer / Sponsor Name"
                    className="h-9 border-[#d5d7da] bg-white text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="font-medium text-[#171717] block mb-1">Banner Headline *</label>
                <Input
                  value={draft.title || ""}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  placeholder="e.g. Flat ₹100 Cashback on Express Dry Clean"
                  className="h-9 border-[#d5d7da] bg-white text-xs"
                />
              </div>

              <div>
                <label className="font-medium text-[#171717] block mb-1">Offer Description</label>
                <Input
                  value={draft.subtitle || ""}
                  onChange={(e) => setDraft({ ...draft, subtitle: e.target.value })}
                  placeholder="Short campaign details shown below the headline"
                  className="h-9 border-[#d5d7da] bg-white text-xs"
                />
              </div>

              {/* Creative Image + Crop */}
              <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-medium text-[#171717]">Banner Creative (16:5 / 16:9)</label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setCropOpen(true)}
                    className="h-7 border-[#286cf0]/40 bg-white text-xs font-medium text-[#286cf0]"
                  >
                    <Crop className="size-3.5 mr-1" />
                    Upload &amp; Crop Banner
                  </Button>
                </div>
                <Input
                  value={draft.imageUrl || ""}
                  onChange={(e) => setDraft({ ...draft, imageUrl: e.target.value })}
                  placeholder="https://res.cloudinary.com/.../banner.jpg"
                  className="h-8 border-[#d5d7da] bg-white text-xs font-mono"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-medium text-[#171717] block mb-1">CTA Label</label>
                  <Input
                    value={draft.ctaText || ""}
                    onChange={(e) => setDraft({ ...draft, ctaText: e.target.value })}
                    placeholder="Explore"
                    className="h-9 border-[#d5d7da] bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="font-medium text-[#171717] block mb-1">Tag / Badge</label>
                  <Input
                    value={draft.badge || ""}
                    onChange={(e) => setDraft({ ...draft, badge: e.target.value })}
                    placeholder="Sponsored"
                    className="h-9 border-[#d5d7da] bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="font-medium text-[#171717] block mb-1">Priority</label>
                  <Input
                    type="number"
                    min={1}
                    value={draft.priority ?? 1}
                    onChange={(e) => setDraft({ ...draft, priority: Number(e.target.value || 1) })}
                    className="h-9 border-[#d5d7da] bg-white text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-medium text-[#171717] block mb-1">Action Type</label>
                  <Select
                    value={draft.actionType || "external_link"}
                    onValueChange={(val) =>
                      setDraft({ ...draft, actionType: val as AdminBanner["actionType"] })
                    }
                  >
                    <SelectTrigger className="h-9 border-[#d5d7da] bg-white text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="external_link">External Web Link</SelectItem>
                      <SelectItem value="internal_route">In-App Screen Route</SelectItem>
                      <SelectItem value="google_form">Google Form</SelectItem>
                      <SelectItem value="reward_scratch">Reward Scratch Card</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="font-medium text-[#171717] block mb-1">Destination Link</label>
                  <Input
                    value={draft.ctaLink || ""}
                    onChange={(e) => setDraft({ ...draft, ctaLink: e.target.value })}
                    placeholder="https://... or /services"
                    className="h-9 border-[#d5d7da] bg-white text-xs font-mono"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 font-medium text-[#171717] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.isActive !== false}
                  onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })}
                  className="size-4 accent-[#286cf0]"
                />
                <span>Active on App Placement</span>
              </label>
            </div>

            {/* RIGHT: Banner Card Preview */}
            <div className="lg:col-span-5">
              <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 space-y-3">
                <div className="text-xs font-medium text-[#171717]">Live Banner Preview</div>
                <div className="overflow-hidden rounded-xl border border-[#e5e5e5] bg-white shadow-xs">
                  {draft.imageUrl ? (
                    <img
                      src={draft.imageUrl}
                      alt={draft.title || "Banner creative"}
                      className="h-36 w-full object-cover"
                    />
                  ) : (
                    <div className="h-28 w-full bg-[#f5f5f5] flex items-center justify-center text-xs text-[#717680]">
                      Upload &amp; crop banner image (16:5)
                    </div>
                  )}
                  <div className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-[#286cf0]/10 border border-[#286cf0]/20 px-2 py-0.5 text-[10px] font-semibold text-[#286cf0]">
                        {draft.badge || "Sponsored"}
                      </span>
                      {draft.sponsorName ? (
                        <span className="text-[11px] text-[#717680] truncate">
                          {draft.sponsorName}
                        </span>
                      ) : null}
                    </div>
                    <h4 className="text-sm font-semibold text-[#171717]">
                      {draft.title || "Banner Headline"}
                    </h4>
                    <p className="text-xs text-[#717680]">
                      {draft.subtitle || "Banner offer details appear here."}
                    </p>
                    <div className="pt-2 flex items-center justify-between border-t border-[#e5e5e5]">
                      <span className="text-[11px] font-mono text-[#717680] truncate max-w-[170px]">
                        {draft.ctaLink || "/services"}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[#286cf0] px-3 py-1.5 text-[11px] font-semibold text-white">
                        {draft.ctaText || "Explore"}
                        <ExternalLink className="size-3" />
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#e5e5e5]">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving || !draft.title?.trim()}
              onClick={() => void handleSubmit()}
              className="h-8 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs font-medium"
            >
              {saving ? "Saving..." : draft._id || draft.id ? "Save Banner" : "Publish Banner"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ThumbnailCropDialog
        open={cropOpen}
        {...(draft.imageUrl ? { initialUrl: draft.imageUrl } : {})}
        defaultAspect="16:5"
        mediaKind="promotions_banner"
        title="Crop Offer Banner Creative"
        onClose={() => setCropOpen(false)}
        onCropped={(url) => setDraft((prev) => ({ ...prev, imageUrl: url }))}
      />
    </>
  );
}

