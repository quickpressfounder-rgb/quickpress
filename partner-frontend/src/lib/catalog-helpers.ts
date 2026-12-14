import type { MasterCatalogItem } from "@/api/partner/partner-services-api";
import type {
  ManagedService,
  ServiceCategoryId,
  ServiceUnit,
} from "@/data/partner-services-mock";

export type CatalogTemplate = {
  id: string;
  masterServiceId: string;
  name: string;
  category: ServiceCategoryId;
  categoryId?: string;
  categoryName: string;
  price: number;
  unit: ServiceUnit;
  estimatedHours: number;
  description: string;
};

/** Maps a raw Admin Master Catalog category slug or label onto UI ServiceCategoryId. */
export function mapMasterCategoryToUi(rawCategory?: string): ServiceCategoryId {
  const rawCat = String(rawCategory || "").trim().toLowerCase();
  const validDirect: ServiceCategoryId[] = [
    "wash",
    "dry-clean",
    "iron",
    "premium",
    "shoe-care",
    "curtain-care",
    "blanket-care",
    "carpet-care",
    "leather-care",
    "home-care",
  ];
  if (validDirect.includes(rawCat as ServiceCategoryId)) {
    return rawCat as ServiceCategoryId;
  }
  if (rawCat.includes("iron") && !rawCat.includes("wash")) return "iron";
  if (rawCat.includes("dry")) return "dry-clean";
  if (rawCat.includes("shoe") || rawCat.includes("sneaker")) return "shoe-care";
  if (rawCat.includes("curtain")) return "curtain-care";
  if (rawCat.includes("carpet")) return "carpet-care";
  if (rawCat.includes("blanket") || rawCat.includes("bedding") || rawCat.includes("home")) return "home-care";
  if (rawCat.includes("bag") || rawCat.includes("leather")) return "leather-care";
  if (rawCat.includes("ethnic") || rawCat.includes("bridal") || rawCat.includes("saree") || rawCat.includes("premium")) {
    return "premium";
  }
  return "wash";
}

/** Normalizes master catalog units (e.g. 'pc', 'Per Kg') into ServiceUnit values. */
export function normalizeCatalogUnit(rawUnit?: string): ServiceUnit {
  const u = String(rawUnit || "piece").trim().toLowerCase();
  if (u === "kg" || u === "per kg") return "kg";
  if (u === "pc" || u === "piece" || u === "per piece") return "piece";
  if (u === "pair" || u === "per pair") return "pair";
  if (u === "set" || u === "per set") return "set";
  if (u === "bag" || u === "per bag") return "bag";
  if (u === "panel" || u === "per panel") return "panel";
  if (u === "fixed" || u === "flat") return "fixed";
  return "piece";
}

/** Converts an Admin Master Catalog entry into a typed CatalogTemplate. */
export function toCatalogTemplate(item: MasterCatalogItem): CatalogTemplate {
  return {
    id: item.id,
    masterServiceId: item.id,
    name: item.name,
    category: mapMasterCategoryToUi(item.category || item.categoryTitle),
    ...(item.categoryId ? { categoryId: item.categoryId } : {}),
    categoryName: item.categoryTitle || item.category || "Wash & Fold",
    price: Number(item.price || 0),
    unit: normalizeCatalogUnit(item.unit),
    estimatedHours: item.defaultHours || 24,
    description: item.desc || "Standard platform laundry & care service.",
  };
}

/** Finds an existing Partner service matching this Admin catalog item across categories. */
export function findMatchingPartnerService(
  tpl: CatalogTemplate,
  services: ManagedService[],
): ManagedService | undefined {
  const tplName = tpl.name.trim().toLowerCase();
  const tplCatUi = String(tpl.category || "").trim().toLowerCase();
  const tplCatName = String(tpl.categoryName || "").trim().toLowerCase();

  return services.find((s) => {
    const sName = s.name.trim().toLowerCase();
    if (sName !== tplName) return false;
    const sCat = String(s.category || "").trim().toLowerCase();
    return sCat === tplCatUi || sCat === tplCatName;
  });
}

