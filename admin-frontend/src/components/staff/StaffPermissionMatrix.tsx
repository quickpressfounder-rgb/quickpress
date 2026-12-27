import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckSquare, Globe, MapPin, Shield, Square } from "lucide-react";
import { toast } from "sonner";

import { PanelCard } from "../layout/PagePrimitives";
import { Button } from "@/shared/ui/button";
import { Checkbox } from "@/shared/ui/checkbox";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import {
  ALL_PERMISSION_MODULES,
  ROLE_PRESETS,
  type PermissionModuleDef,
} from "@/lib/staff-rbac";
import { updateStaffPermissions, type StaffMember } from "@/api/staff";

function parsePermissionsState(rawPerms: string[]): {
  isAll: boolean;
  set: Set<string>;
} {
  const lower = new Set(rawPerms.map((p) => String(p).trim().toLowerCase()).filter(Boolean));
  const isAll = lower.has("all") || lower.has("*");
  return { isAll, set: lower };
}

function moduleHasAction(
  perms: Set<string>,
  isAll: boolean,
  key: string,
  action: "read" | "edit" | "payment" | "delete"
): boolean {
  if (isAll) return true;
  if (perms.has(key)) return true;
  if (action === "read") {
    return (
      perms.has(`${key}:read`) ||
      perms.has(`${key}:view`) ||
      perms.has(`${key}:edit`) ||
      perms.has(`${key}:payment`) ||
      perms.has(`${key}:delete`) ||
      (key === "finance-engine" &&
        (perms.has("finance:read") ||
          perms.has("finance:view") ||
          perms.has("finance:edit") ||
          perms.has("finance:payment")))
    );
  }
  if (key === "finance-engine") {
    return perms.has(`${key}:${action}`) || perms.has(`finance:${action}`);
  }
  return perms.has(`${key}:${action}`);
}

export function StaffPermissionMatrix({
  staff,
  availableCities,
  disabled = false,
  onSaved,
}: {
  staff: StaffMember;
  availableCities: string[];
  disabled?: boolean;
  onSaved?: () => void;
}) {
  const queryClient = useQueryClient();

  const [perms, setPerms] = useState<string[]>(staff.permissions || []);
  const [allCities, setAllCities] = useState<boolean>(
    staff.isSuperAdmin ? true : staff.allCities !== false
  );
  const [selectedCities, setSelectedCities] = useState<string[]>(staff.allowedCities || []);
  const [pincodesInput, setPincodesInput] = useState<string>(
    (staff.allowedPincodes || []).join(", ")
  );

  useEffect(() => {
    setPerms(staff.permissions || []);
    setAllCities(staff.isSuperAdmin ? true : staff.allCities !== false);
    setSelectedCities(staff.allowedCities || []);
    setPincodesInput((staff.allowedPincodes || []).join(", "));
  }, [staff.id, staff.permissions, staff.allCities, staff.allowedCities, staff.allowedPincodes, staff.isSuperAdmin]);

  const { isAll, set: permSet } = parsePermissionsState(perms);
  const isSuper = Boolean(staff.isSuperAdmin) || isAll;

  const toggleAction = (
    mod: PermissionModuleDef,
    action: "read" | "edit" | "payment" | "delete"
  ) => {
    if (disabled || staff.isSuperAdmin) return;
    const next = new Set(permSet);
    // Expand bare module token or legacy :view before mutating cleanly
    if (next.has("all") || next.has("*")) {
      next.delete("all");
      next.delete("*");
    }
    if (next.has(mod.key)) {
      next.delete(mod.key);
      next.add(`${mod.key}:read`);
      next.add(`${mod.key}:edit`);
    }
    if (next.has(`${mod.key}:view`)) {
      next.delete(`${mod.key}:view`);
      next.add(`${mod.key}:read`);
    }

    const token = `${mod.key}:${action}`;
    if (next.has(token)) {
      next.delete(token);
      if (action === "read") {
        next.delete(`${mod.key}:edit`);
        next.delete(`${mod.key}:payment`);
        next.delete(`${mod.key}:delete`);
      }
    } else {
      next.add(token);
      next.add(`${mod.key}:read`);
    }
    setPerms(Array.from(next).sort());
  };

  const applyPreset = (presetKey: string) => {
    if (disabled || staff.isSuperAdmin) return;
    const p = ROLE_PRESETS[presetKey];
    if (!p) return;
    setPerms([...p.permissions]);
    setAllCities(p.defaultAllCities);
    toast.info(`Applied "${presetKey}" permission preset (click Save to apply)`);
  };

  const toggleCity = (city: string) => {
    if (disabled || allCities) return;
    setSelectedCities((prev) =>
      prev.includes(city) ? prev.filter((c) => c !== city) : [...prev, city]
    );
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const pins = pincodesInput
        .split(/[,\s;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      return updateStaffPermissions(staff.id, {
        permissions: perms,
        allCities,
        allowedCities: allCities ? [] : selectedCities,
        allowedPincodes: allCities ? [] : pins,
      });
    },
    onSuccess: () => {
      toast.success(`Permissions & area scope saved for ${staff.name}`);
      queryClient.invalidateQueries({ queryKey: ["admin", "staff"] });
      onSaved?.();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to save permissions"),
  });

  const categories = Array.from(new Set(ALL_PERMISSION_MODULES.map((m) => m.category)));
  const allCitiesOptions = Array.from(
    new Set([...availableCities, ...selectedCities])
  ).filter(Boolean);

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="rounded-xl border border-[#e5e5e5] bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-[#171717]">{staff.name}</h3>
            <span className="rounded border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-[#717680]">
              {staff.role}
            </span>
          </div>
          <p className="text-xs text-[#717680] mt-0.5">{staff.email}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!staff.isSuperAdmin ? (
            <Select onValueChange={applyPreset} disabled={disabled}>
              <SelectTrigger className="h-8 w-[190px] border-[#d5d7da] bg-white text-xs text-[#171717]">
                <SelectValue placeholder="Apply Role Preset..." />
              </SelectTrigger>
              <SelectContent>
                {Object.keys(ROLE_PRESETS)
                  .filter((k) => k !== "Super Admin")
                  .map((k) => (
                    <SelectItem key={k} value={k}>
                      {k}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          ) : null}

          <Button
            type="button"
            size="sm"
            disabled={disabled || Boolean(staff.isSuperAdmin) || saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
            className="h-8 bg-[#286cf0] hover:bg-[#1f5ad1] text-white text-xs font-medium px-4"
          >
            <Shield className="size-3.5 mr-1.5" />
            {staff.isSuperAdmin
              ? "Super Admin Full Access"
              : saveMutation.isPending
              ? "Saving..."
              : "Save Permissions & Area"}
          </Button>
        </div>
      </div>

      {/* Area-Wise Permission Card */}
      <PanelCard
        title="Area-Wise Access Control (Cities & Pincodes)"
        icon={<MapPin className="size-4 text-[#286cf0]" />}
      >
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={disabled || Boolean(staff.isSuperAdmin)}
              onClick={() => setAllCities(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-medium cursor-pointer transition-colors ${
                allCities
                  ? "border-[#286cf0] bg-[#286cf0] text-white"
                  : "border-[#d5d7da] bg-white text-[#717680] hover:text-[#171717]"
              }`}
            >
              <Globe className="size-3.5" />
              All Operating Cities (Unrestricted)
            </button>
            <button
              type="button"
              disabled={disabled || Boolean(staff.isSuperAdmin)}
              onClick={() => setAllCities(false)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-medium cursor-pointer transition-colors ${
                !allCities
                  ? "border-[#286cf0] bg-[#286cf0] text-white"
                  : "border-[#d5d7da] bg-white text-[#717680] hover:text-[#171717]"
              }`}
            >
              <MapPin className="size-3.5" />
              Restrict to Assigned Cities / Pincodes
            </button>
          </div>

          {!allCities ? (
            <div className="space-y-3 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5">
              <div>
                <Label className="text-[11px] font-semibold uppercase tracking-wider text-[#717680] block mb-2">
                  Select Operating Cities Allowed
                </Label>
                {allCitiesOptions.length === 0 ? (
                  <p className="text-xs text-[#717680]">
                    No operating cities found yet in Cities or Partner directories.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {allCitiesOptions.map((c) => {
                      const active = selectedCities.includes(c);
                      return (
                        <button
                          key={c}
                          type="button"
                          disabled={disabled}
                          onClick={() => toggleCity(c)}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
                            active
                              ? "border-[#286cf0] bg-[#286cf0]/10 text-[#286cf0]"
                              : "border-[#d5d7da] bg-white text-[#171717]"
                          }`}
                        >
                          {active ? (
                            <CheckSquare className="size-3.5" />
                          ) : (
                            <Square className="size-3.5 text-[#a4a7ae]" />
                          )}
                          {c}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <Label className="text-[11px] font-medium text-[#717680]">
                  Specific Pincodes (Optional, comma-separated)
                </Label>
                <Input
                  value={pincodesInput}
                  disabled={disabled}
                  onChange={(e) => setPincodesInput(e.target.value)}
                  placeholder="e.g. 207123, 208001"
                  className="mt-1 h-8 max-w-md border-[#d5d7da] bg-white font-mono text-xs"
                />
              </div>
            </div>
          ) : null}
        </div>
      </PanelCard>

      {/* Clean Module x Action Permission Matrix (Zero Emojis) */}
      <PanelCard title="Module Permissions Matrix (Read · Edit · Payment · Delete)">
        <div className="space-y-5">
          {categories.map((cat) => {
            const mods = ALL_PERMISSION_MODULES.filter((m) => m.category === cat);
            return (
              <div key={cat} className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[#717680]">
                  {cat}
                </h4>
                <div className="overflow-x-auto rounded-lg border border-[#e5e5e5]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[11px] font-medium text-[#717680]">
                      <tr>
                        <th className="py-2 px-3">Module &amp; Capability</th>
                        <th className="py-2 px-3 text-center w-20">Read</th>
                        <th className="py-2 px-3 text-center w-20">Edit</th>
                        <th className="py-2 px-3 text-center w-24">Payment</th>
                        <th className="py-2 px-3 text-center w-20">Delete</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e5e5e5] bg-white">
                      {mods.map((mod) => {
                        const r = moduleHasAction(permSet, isSuper, mod.key, "read");
                        const e = moduleHasAction(permSet, isSuper, mod.key, "edit");
                        const p = moduleHasAction(permSet, isSuper, mod.key, "payment");
                        const d = moduleHasAction(permSet, isSuper, mod.key, "delete");
                        return (
                          <tr key={mod.key} className="hover:bg-[#fafafa]">
                            <td className="py-2.5 px-3">
                              <p className="font-medium text-[#171717]">{mod.label}</p>
                              <p className="text-[11px] text-[#717680]">{mod.description}</p>
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <Checkbox
                                checked={r}
                                disabled={disabled || Boolean(staff.isSuperAdmin)}
                                onCheckedChange={() => toggleAction(mod, "read")}
                              />
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <Checkbox
                                checked={e}
                                disabled={disabled || Boolean(staff.isSuperAdmin)}
                                onCheckedChange={() => toggleAction(mod, "edit")}
                              />
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              {mod.supportsPayment ? (
                                <Checkbox
                                  checked={p}
                                  disabled={disabled || Boolean(staff.isSuperAdmin)}
                                  onCheckedChange={() => toggleAction(mod, "payment")}
                                />
                              ) : (
                                <span className="text-[#d5d7da]">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              {mod.supportsDelete ? (
                                <Checkbox
                                  checked={d}
                                  disabled={disabled || Boolean(staff.isSuperAdmin)}
                                  onCheckedChange={() => toggleAction(mod, "delete")}
                                />
                              ) : (
                                <span className="text-[#d5d7da]">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      </PanelCard>
    </div>
  );
}

