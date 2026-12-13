import {
  BedDouble,
  Briefcase,
  Crown,
  Flame,
  Footprints,
  Grid2X2,
  Layers,
  PanelTop,
  Shirt,
  WashingMachine,
} from "lucide-react";

/** Shared category icon mapper — crisp Lucide line strokes only (zero AI or 3D icons). */
export function ServiceCategoryIcon({
  icon,
  category,
  className = "size-4",
}: {
  icon?: string | undefined;
  category?: string | undefined;
  className?: string | undefined;
}) {
  const key = `${icon || ""} ${category || ""}`.toLowerCase();

  if (key.includes("wash")) return <WashingMachine className={className} />;
  if (key.includes("iron") || key.includes("flame") || key.includes("steam")) return <Flame className={className} />;
  if (key.includes("dry") || key.includes("shirt") || key.includes("suit")) return <Shirt className={className} />;
  if (key.includes("bridal") || key.includes("silk") || key.includes("premium") || key.includes("crown"))
    return <Crown className={className} />;
  if (key.includes("shoe") || key.includes("sneaker") || key.includes("footprint"))
    return <Footprints className={className} />;
  if (key.includes("curtain") || key.includes("blinds") || key.includes("panel"))
    return <PanelTop className={className} />;
  if (key.includes("blanket") || key.includes("quilt") || key.includes("bed"))
    return <BedDouble className={className} />;
  if (key.includes("carpet") || key.includes("rug") || key.includes("grid")) return <Grid2X2 className={className} />;
  if (key.includes("bag") || key.includes("leather") || key.includes("briefcase"))
    return <Briefcase className={className} />;

  return <Layers className={className} />;
}

