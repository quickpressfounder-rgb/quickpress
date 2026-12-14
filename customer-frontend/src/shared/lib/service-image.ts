import washFoldImg from "@/shared/assets/item-wash-fold.jpg";
import dryCleanImg from "@/shared/assets/item-dry-clean.jpg";
import steamIronImg from "@/shared/assets/item-steam-iron.jpg";
import premiumImg from "@/shared/assets/item-premium.jpg";
import shoesImg from "@/shared/assets/item-shoes.jpg";
import curtainImg from "@/shared/assets/item-curtain.jpg";
import blanketImg from "@/shared/assets/item-blanket.jpg";
import carpetImg from "@/shared/assets/item-carpet.jpg";
import expressImg from "@/shared/assets/item-express.jpg";
import bagLeatherImg from "@/shared/assets/item-bag-leather.jpg";

/**
 * Resolve the best category- and garment-appropriate service thumbnail.
 * Accepts an optional `categoryName` so identical garment titles (e.g. "Shirt")
 * render distinct imagery across Wash & Fold, Steam Iron, and Dry Clean.
 */
export function resolveCategoryServiceImage(
  title?: string | null,
  img?: string | null,
  categoryName?: string | null,
): string {
  if (
    img &&
    (img.startsWith("http://") ||
      img.startsWith("https://") ||
      img.startsWith("data:") ||
      img.startsWith("/uploads/"))
  ) {
    return img;
  }

  const titleLower = (title || "").toLowerCase();
  const catLower = (categoryName || "").toLowerCase();
  const combined = `${titleLower} ${catLower}`.trim();

  if (
    combined.includes("bag") ||
    combined.includes("handbag") ||
    combined.includes("tote") ||
    combined.includes("backpack") ||
    combined.includes("leather jacket") ||
    combined.includes("leather care")
  ) {
    return bagLeatherImg;
  }
  if (
    combined.includes("shoe") ||
    combined.includes("sneaker") ||
    combined.includes("footwear") ||
    combined.includes("suede")
  ) {
    return shoesImg;
  }
  if (combined.includes("curtain") || combined.includes("drape")) {
    return curtainImg;
  }
  if (combined.includes("carpet") || combined.includes("rug")) {
    return carpetImg;
  }
  if (
    combined.includes("blanket") ||
    combined.includes("quilt") ||
    combined.includes("razai") ||
    combined.includes("comforter") ||
    combined.includes("bedding") ||
    combined.includes("bedsheet")
  ) {
    return blanketImg;
  }
  if (
    combined.includes("lehenga") ||
    combined.includes("sherwani") ||
    combined.includes("saree") ||
    combined.includes("salwar") ||
    combined.includes("anarkali") ||
    combined.includes("silk") ||
    combined.includes("bridal") ||
    combined.includes("ethnic") ||
    combined.includes("luxury") ||
    combined.includes("premium")
  ) {
    return premiumImg;
  }
  if (combined.includes("steam") && !combined.includes("wash")) {
    return steamIronImg;
  }
  if (catLower.includes("iron") && !catLower.includes("wash")) {
    return steamIronImg;
  }
  if (
    catLower.includes("dry") ||
    combined.includes("dry clean") ||
    combined.includes("blazer") ||
    combined.includes("suit") ||
    combined.includes("overcoat") ||
    combined.includes("sweater") ||
    combined.includes("cardigan")
  ) {
    return dryCleanImg;
  }
  if (combined.includes("iron")) {
    return steamIronImg;
  }
  if (combined.includes("express")) {
    return expressImg;
  }
  if (img && img.startsWith("/") && !img.includes("wash-fold.jpg")) {
    return img;
  }
  return washFoldImg;
}

