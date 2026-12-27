import {
  Award,
  Bike,
  Building2,
  IndianRupee,
  Layers,
  MapPin,
  PackageCheck,
  Users,
} from "lucide-react";

export type ServicesKpiKey =
  | "total_services"
  | "service_gmv"
  | "units_sold"
  | "unique_customers"
  | "best_service"
  | "top_area_pin"
  | "top_partner"
  | "top_rider";

export interface ServicesKpiMeta {
  key: ServicesKpiKey;
  label: string;
  shortLabel: string;
  description: string;
  icon: typeof Layers;
  isCount?: boolean;
}

export const SERVICES_KPI_LIST: ServicesKpiMeta[] = [
  {
    key: "total_services",
    label: "Recorded Services & Catalog",
    shortLabel: "Recorded Services",
    description: "Master catalog, partner store custom items & order-recorded services",
    icon: Layers,
    isCount: true,
  },
  {
    key: "service_gmv",
    label: "Realized Service GMV",
    shortLabel: "Service GMV",
    description: "Reconciled item revenue across paid & COD orders excluding cancellations",
    icon: IndianRupee,
    isCount: false,
  },
  {
    key: "units_sold",
    label: "Total Units / Garments Sold",
    shortLabel: "Units Sold",
    description: "Pieces, kg, pairs & sets sold across delivered and in-flight orders",
    icon: PackageCheck,
    isCount: true,
  },
  {
    key: "unique_customers",
    label: "Unique Customers & Reach",
    shortLabel: "Customer Reach",
    description: "Unique buyers ordering services plus repeat buyer share",
    icon: Users,
    isCount: true,
  },
  {
    key: "best_service",
    label: "Best & Top Selling Service",
    shortLabel: "Best Service",
    description: "Highest revenue & volume service ranked by GMV, units, and rating",
    icon: Award,
    isCount: false,
  },
  {
    key: "top_area_pin",
    label: "Top Selling Area & Pincode",
    shortLabel: "Top Area & PIN",
    description: "Leading 6-digit pincode, locality/sector & city service demand",
    icon: MapPin,
    isCount: false,
  },
  {
    key: "top_partner",
    label: "Top Partner in Services",
    shortLabel: "Top Partner",
    description: "Top laundromat partner by service GMV, order fulfillment & rate coverage",
    icon: Building2,
    isCount: false,
  },
  {
    key: "top_rider",
    label: "Top Service Captain / Rider",
    shortLabel: "Top Rider",
    description: "Delivery captain or own-fleet staff handling the most service orders",
    icon: Bike,
    isCount: true,
  },
];

export const VALID_SERVICES_KPI_KEYS = new Set<string>(SERVICES_KPI_LIST.map((k) => k.key));

export function formatServiceInr(v: number): string {
  const num = Number(v || 0);
  const abs = Math.abs(num);
  return `${num < 0 ? "-" : ""}₹${abs.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

