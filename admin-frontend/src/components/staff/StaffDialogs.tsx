import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckSquare, ChevronDown, Globe, Lock, Mail, MapPin, Shield, Square, UserPlus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Checkbox } from "@/shared/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { inviteStaff, updateStaff, type StaffMember } from "@/api/staff";
import {
  ALL_PERMISSION_MODULES,
  moduleHasPermission,
  ROLE_PRESETS,
  toggleModulePermission,
} from "@/lib/staff-rbac";

export function AddEditStaffDialog({
  open,
  editing,
  availableCities,
  isActorSuperAdmin,
  onClose,
}: {
  open: boolean;
  editing: StaffMember | null;
  availableCities: string[];
  isActorSuperAdmin: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("Operations Admin");
  const [allCities, setAllCities] = useState(true);
  const [allowedCities, setAllowedCities] = useState<string[]>([]);
  const [pincodesInput, setPincodesInput] = useState("");
  const [permissions, setPermissions] = useState<string[]>(
    ROLE_PRESETS["Operations Admin"]!.permissions
  );
  const [showCustomPerms, setShowCustomPerms] = useState(false);
  const [sendInviteEmail, setSendInviteEmail] = useState(true);

  useEffect(() => {
    if (!open) return;
    setShowCustomPerms(false);
    setSendInviteEmail(true);
    if (editing) {
      setName(editing.name || "");
      setEmail(editing.email || "");
      setPhone(editing.phone || "");
      setPassword("");
      setRole(editing.role || "Operations Admin");
      setAllCities(editing.isSuperAdmin ? true : editing.allCities !== false);
      setAllowedCities(editing.allowedCities || []);
      setPincodesInput((editing.allowedPincodes || []).join(", "));
      setPermissions(editing.permissions || []);
    } else {
      setName("");
      setEmail("");
      setPhone("");
      setPassword("");
      setRole("Operations Admin");
      setAllCities(true);
      setAllowedCities([]);
      setPincodesInput("");
      setPermissions(ROLE_PRESETS["Operations Admin"]!.permissions);
    }
  }, [open, editing]);

  const handleRoleChange = (nextRole: string) => {
    setRole(nextRole);
    if (ROLE_PRESETS[nextRole]) {
      setPermissions([...ROLE_PRESETS[nextRole]!.permissions]);
      if (!editing) {
        setAllCities(ROLE_PRESETS[nextRole]!.defaultAllCities);
      }
    }
  };

  const toggleCity = (c: string) => {
    setAllowedCities((prev) =>
      prev.includes(c) ? prev.filter((it) => it !== c) : [...prev, c]
    );
  };

  const isSelectedSuper = role.toLowerCase().includes("super") || permissions.includes("all");

  const saveMutation = useMutation({
    mutationFn: () => {
      const pins = pincodesInput
        .split(/[,\s;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const base = {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        role,
        allCities: isSelectedSuper ? true : allCities,
        allowedCities: isSelectedSuper || allCities ? [] : allowedCities,
        allowedPincodes: isSelectedSuper || allCities ? [] : pins,
        permissions,
        ...(editing ? {} : { sendInviteEmail }),
        ...(password.trim().length >= 6 ? { password: password.trim() } : {}),
      };
      if (editing) {
        return updateStaff(editing.id, base);
      }
      return inviteStaff(base);
    },
    onSuccess: (res: any) => {
      if (editing) {
        toast.success(`Updated staff profile for ${name}`);
      } else if (sendInviteEmail && res?.inviteEmailSent) {
        toast.success(`${name} added & sign-in invite sent to ${email.trim().toLowerCase()}`);
      } else {
        toast.success(`Enrolled ${name} — can now sign in with ${email.trim().toLowerCase()}`);
      }
      void queryClient.invalidateQueries({ queryKey: ["admin", "staff"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-command"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-kpi"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-audit-logs"] });
      onClose();
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to save staff member");
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) {
      toast.error("Name and Email are required.");
      return;
    }
    if (!allCities && allowedCities.length === 0) {
      toast.error("Select at least 1 City or enable All Cities.");
      return;
    }
    saveMutation.mutate();
  };

  const cityChoices = Array.from(new Set([...availableCities, ...allowedCities])).filter(
    Boolean
  );

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-lg bg-white border-[#e5e5e5] max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm font-bold text-[#171717] flex items-center gap-2">
            <UserPlus className="size-4 text-[#286cf0]" />
            {editing ? `Edit Staff: ${editing.name}` : "Add New Staff Member"}
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Assign role permissions and city-level territory boundaries. Fine-grained Read, Edit &amp; Payment toggles can be adjusted anytime in Permissions Matrix.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-medium">Full Name *</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="e.g. Ankit Verma"
                className="mt-1 h-8 border-[#d5d7da]"
              />
            </div>
            <div>
              <Label className="text-xs font-medium">Work Email *</Label>
              <Input
                type="email"
                value={email}
                disabled={Boolean(editing)}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="name@withquickpress.com"
                className="mt-1 h-8 border-[#d5d7da]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-medium">Phone Number</Label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="10-digit mobile"
                className="mt-1 h-8 border-[#d5d7da]"
              />
            </div>
            <div>
              <Label className="text-xs font-medium">
                {editing ? "New Password (Optional)" : "Password (Optional — OTP Ready)"}
              </Label>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={editing ? "Leave blank to keep" : "Blank = Email OTP / Google"}
                className="mt-1 h-8 border-[#d5d7da]"
              />
            </div>
          </div>

          <div>
            <Label className="text-xs font-medium">Role &amp; Permission Preset</Label>
            <Select value={role} onValueChange={handleRoleChange}>
              <SelectTrigger className="mt-1 h-9 border-[#d5d7da] bg-white text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.keys(ROLE_PRESETS)
                  .filter((r) => isActorSuperAdmin || r !== "Super Admin")
                  .map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            {ROLE_PRESETS[role] ? (
              <p className="mt-1 text-[11px] text-[#717680]">
                {ROLE_PRESETS[role]!.summary}
              </p>
            ) : null}
          </div>

          {/* Area-Wise Permission Selector */}
          <div className="space-y-2 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
            <Label className="text-[11px] font-semibold uppercase tracking-wider text-[#717680] block">
              Area Permission Scope
            </Label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setAllCities(true)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  allCities
                    ? "border-[#286cf0] bg-[#286cf0] text-white"
                    : "border-[#d5d7da] bg-white text-[#717680]"
                }`}
              >
                <Globe className="size-3.5" />
                All Cities
              </button>
              <button
                type="button"
                onClick={() => setAllCities(false)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  !allCities
                    ? "border-[#286cf0] bg-[#286cf0] text-white"
                    : "border-[#d5d7da] bg-white text-[#717680]"
                }`}
              >
                <MapPin className="size-3.5" />
                Assigned Cities Only
              </button>
            </div>

            {!allCities ? (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap gap-1.5">
                  {cityChoices.length === 0 ? (
                    <span className="text-[11px] text-[#717680]">
                      Add cities first in Cities module, or allow All Cities.
                    </span>
                  ) : (
                    cityChoices.map((c) => {
                      const active = allowedCities.includes(c);
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => toggleCity(c)}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                            active
                              ? "border-[#286cf0] bg-[#286cf0]/10 text-[#286cf0]"
                              : "border-[#d5d7da] bg-white text-[#171717]"
                          }`}
                        >
                          {active ? (
                            <CheckSquare className="size-3" />
                          ) : (
                            <Square className="size-3 text-[#a4a7ae]" />
                          )}
                          {c}
                        </button>
                      );
                    })
                  )}
                </div>
                <Input
                  value={pincodesInput}
                  onChange={(e) => setPincodesInput(e.target.value)}
                  placeholder="Optional pincodes (e.g. 207123)"
                  className="h-8 border-[#d5d7da] bg-white font-mono text-xs"
                />
              </div>
            ) : null}
          </div>

          {/* Inline Module Permissions Selector */}
          {!isSelectedSuper ? (
            <div className="rounded-lg border border-[#e5e5e5] bg-white">
              <button
                type="button"
                onClick={() => setShowCustomPerms((prev) => !prev)}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Shield className="size-3.5 text-[#286cf0]" />
                  <span>Module Permissions ({permissions.length} assigned)</span>
                </span>
                <ChevronDown
                  className={`size-4 text-[#717680] transition-transform ${
                    showCustomPerms ? "rotate-180" : ""
                  }`}
                />
              </button>
              {showCustomPerms ? (
                <div className="max-h-56 overflow-y-auto border-t border-[#e5e5e5] p-2.5 space-y-1.5">
                  <div className="grid grid-cols-[1fr_44px_44px_44px_44px] items-center gap-1 px-1 pb-1 text-[10px] font-semibold uppercase text-[#717680] border-b border-[#e5e5e5]">
                    <span>Module</span>
                    <span className="text-center">Read</span>
                    <span className="text-center">Edit</span>
                    <span className="text-center">Pay</span>
                    <span className="text-center">Del</span>
                  </div>
                  {ALL_PERMISSION_MODULES.map((mod) => {
                    const r = moduleHasPermission(permissions, mod.key, "read");
                    const e = moduleHasPermission(permissions, mod.key, "edit");
                    const p = moduleHasPermission(permissions, mod.key, "payment");
                    const d = moduleHasPermission(permissions, mod.key, "delete");
                    return (
                      <div
                        key={mod.key}
                        className="grid grid-cols-[1fr_44px_44px_44px_44px] items-center gap-1 px-1 py-1 text-[11px] hover:bg-[#fafafa] rounded"
                      >
                        <span className="font-medium text-[#171717] truncate" title={mod.description}>
                          {mod.label}
                        </span>
                        <div className="flex justify-center">
                          <Checkbox
                            checked={r}
                            onCheckedChange={() =>
                              setPermissions((prev) => toggleModulePermission(prev, mod.key, "read"))
                            }
                          />
                        </div>
                        <div className="flex justify-center">
                          <Checkbox
                            checked={e}
                            onCheckedChange={() =>
                              setPermissions((prev) => toggleModulePermission(prev, mod.key, "edit"))
                            }
                          />
                        </div>
                        <div className="flex justify-center">
                          {mod.supportsPayment ? (
                            <Checkbox
                              checked={p}
                              onCheckedChange={() =>
                                setPermissions((prev) => toggleModulePermission(prev, mod.key, "payment"))
                              }
                            />
                          ) : (
                            <span className="text-[#d5d7da]">—</span>
                          )}
                        </div>
                        <div className="flex justify-center">
                          {mod.supportsDelete ? (
                            <Checkbox
                              checked={d}
                              onCheckedChange={() =>
                                setPermissions((prev) => toggleModulePermission(prev, mod.key, "delete"))
                              }
                            />
                          ) : (
                            <span className="text-[#d5d7da]">—</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          {!editing ? (
            <label className="flex items-center gap-2 rounded-lg border border-[#e5e5e5] bg-[#fafafa] px-3 py-2 text-xs text-[#171717] cursor-pointer">
              <Checkbox
                checked={sendInviteEmail}
                onCheckedChange={(val) => setSendInviteEmail(Boolean(val))}
              />
              <Mail className="size-3.5 text-[#286cf0]" />
              <span>Send Staff Sign-In Invite email immediately after creation</span>
            </label>
          ) : null}

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={saveMutation.isPending}
              className="bg-[#286cf0] hover:bg-[#1f5ad1] text-white"
            >
              {saveMutation.isPending
                ? "Saving..."
                : editing
                ? "Save Changes"
                : "Create Staff Account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AuditLogDetailDialog({
  log,
  onClose,
}: {
  log: {
    id: string;
    actor: string;
    actorEmail?: string;
    actorRole?: string;
    actorScope?: string;
    action: string;
    permissionType?: string;
    target: string;
    city?: string;
    at: string;
    entryHash?: string;
    meta?: Record<string, any>;
  } | null;
  onClose: () => void;
}) {
  if (!log) return null;
  return (
    <Dialog open={Boolean(log)} onOpenChange={onClose}>
      <DialogContent className="max-w-lg bg-white border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-sm font-bold text-[#171717] flex items-center gap-2">
            <Lock className="size-4 text-[#05ac5f]" />
            Immutable Audit Record
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Append-only log entry — permanently locked and non-deletable.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
            <div>
              <span className="text-[10px] uppercase text-[#717680] font-semibold">Actor</span>
              <p className="font-semibold text-[#171717]">{log.actor}</p>
              {log.actorEmail ? (
                <p className="text-[11px] text-[#717680]">{log.actorEmail}</p>
              ) : null}
            </div>
            <div>
              <span className="text-[10px] uppercase text-[#717680] font-semibold">Role &amp; Area</span>
              <p className="font-medium text-[#171717]">{log.actorRole || "Admin"}</p>
              <p className="text-[11px] text-[#717680]">
                {log.city || log.actorScope || "All Cities"}
              </p>
            </div>
            <div>
              <span className="text-[10px] uppercase text-[#717680] font-semibold">Action &amp; Permission</span>
              <p className="font-mono font-semibold text-[#286cf0]">{log.action}</p>
              <p className="text-[11px] uppercase text-[#717680]">
                {log.permissionType || "edit"}
              </p>
            </div>
            <div>
              <span className="text-[10px] uppercase text-[#717680] font-semibold">Target</span>
              <p className="font-mono text-[#171717] break-all">{log.target}</p>
            </div>
          </div>

          {log.entryHash ? (
            <div className="rounded border border-[#e5e5e5] bg-white px-3 py-2 font-mono text-[10px] text-[#717680] break-all">
              SHA-256 Chain Digest: {log.entryHash}
            </div>
          ) : null}

          <div>
            <Label className="text-[11px] font-semibold text-[#717680]">Recorded Payload Metadata</Label>
            <pre className="mt-1 max-h-48 overflow-auto rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 font-mono text-[11px] text-[#171717]">
              {JSON.stringify(log.meta || {}, null, 2)}
            </pre>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

