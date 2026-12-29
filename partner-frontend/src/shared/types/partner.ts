// Partner app domain types. These mirror the shared QuickPress backend contracts
// consumed by both customer-frontend and partner-frontend.

export type PartnerAuthStep = "phone" | "otp" | "registration" | "ready";

export type DevicePermissionsSnapshot = {
  platform: "android" | "ios" | "web";
  notificationsGranted: boolean;
  overlayGranted: boolean;
  fullScreenIntentGranted: boolean;
  batteryExempt: boolean;
  locationGranted: boolean;
  cameraGranted: boolean;
  fcmTokenSynced: boolean;
  verifiedAt: string;
};

export type PartnerSession = {
  token?: string;
  partnerId: string;
  phone: string;
  email?: string | null;
  businessName: string;
  ownerName?: string;
  city?: string;
  isVerified: boolean;
  isOnboarded: boolean;
  status?: string;
  kycStatus?: string;
};

export type BusinessCategory =
  | "laundry"
  | "wash"
  | "dry-clean"
  | "iron"
  | "premium"
  | "shoe-care"
  | "curtain-care"
  | "blanket-care"
  | "carpet-care"
  | "leather-care"
  | "home-care";

export type BusinessRegistrationPayload = {
  businessName: string;
  ownerName: string;
  firstName?: string;
  lastName?: string;
  category: BusinessCategory;
  entityType?: "individual_huf" | "company_llp_firm" | string;
  gstRegistrationType?: "unregistered" | "regular" | string;
  gstin?: string;
  partnerType?: "independent" | "regional_chain" | "franchise_collab" | string;
  parentBrandName?: string;
  franchiseNocUrl?: string;
  franchiseNocVerified?: boolean;
  tumbleDryerVerified?: boolean;
  minimumOrderValue?: number;
  deliverySubsidyOwner?: "partner" | "platform" | string;
  address: string;
  city: string;
  state?: string;
  area?: string;
  pincode: string;
  servicePincodes?: string[];
  sectors?: string[];
  openingTime: string;
  closingTime: string;
  email?: string;
  isEmailVerified?: boolean;
  phone?: string;
  pan?: string;
  aadhaar?: string;
  ownerPhoto?: string;
  aadhaarFront?: string;
  aadhaarBack?: string;
  panCard?: string;
  chequePhoto?: string;
  alternatePhone?: string;
  gender?: string;
  dob?: string;
  servicePrices?: Record<string, number>;
  serviceTurnarounds?: Record<string, number>;
  serviceUnits?: Record<string, string>;
  serviceConfigs?: any;
  experience?: string;
  pickupRadiusKm?: number;
  deliveryRadiusKm?: number;
  deliveryFleetMode?: "quickpress_fleet" | "partner_own_fleet" | string;
  usesOwnRiders?: boolean;
  weeklyOff?: string;
  emergencyClosing?: string;
  accountHolder?: string;
  bankName?: string;
  accountNumber?: string;
  ifsc?: string;
  logo?: string;
  banner?: string;
  gallery?: string[];
  latitude?: number;
  longitude?: number;
  services?: Array<
    | string
    | {
        id?: string;
        name: string;
        price: number;
        regularPrice?: number;
        unit: string;
        turnaroundHours?: number;
        regularSlaHours?: number;
        expressAvailable?: boolean;
        expressPrice?: number;
        expressSlaHours?: number;
        notes?: string;
        category?: string;
        image?: string;
        enabled?: boolean;
      }
  >;
  agreementSigned?: boolean;
  agreementStatus?: string;
  signatureUrl?: string;
  signedAt?: string;
  signedByName?: string;
  agreementVersion?: string;
  referral_code?: string;
  referralCode?: string;
  devicePermissions?: DevicePermissionsSnapshot;
};

export type PartnerOrderStatus =
  | "new"
  | "accepted"
  | "picked"
  | "processing"
  | "ready"
  | "delivered"
  | "cancelled";

export type PartnerOrderItem = {
  id: string;
  name: string;
  qty: number;
  price: number;
};

export type DefectType =
  | "stain"
  | "torn_or_cut"
  | "broken_button"
  | "color_bleed_risk"
  | "burn_mark"
  | "missing_accessory"
  | "other";

export type CustomerDefectStatus = "pending" | "proceed_wash" | "return_unwashed";

export type GarmentDefect = {
  defect_id: string;
  order_id: string;
  order_code?: string;
  item_name: string;
  defect_type: DefectType;
  photo_url: string;
  description?: string;
  reported_by_id: string;
  reported_by_role?: string;
  reported_by_name?: string;
  reported_at: string;
  customer_status: CustomerDefectStatus;
  customer_note?: string;
  customer_responded_at?: string | null;
  admin_override_status?: string | null;
  admin_override_notes?: string | null;
};

export type DoorstepPickupRecord = {
  verified: boolean;
  verifiedAt: string;
  verifiedBy: string;
  bagTag?: string;
  piecesPickedUp: number;
  expectedPieces: number;
  hasDiscrepancy: boolean;
  notes?: string;
  bagPhotoUrl?: string;
  customerConfirmed: boolean;
};

export type PartnerIntakeRecord = {
  verified: boolean;
  verifiedAt: string;
  verifiedBy: string;
  bagTagReceived?: string;
  piecesReceived: number;
  doorstepPieces?: number;
  hasDiscrepancy: boolean;
  discrepancyType?: string;
  notes?: string;
  custodyAccepted: boolean;
  intakeStatus: "verified" | "discrepancy";
};

export type GarmentVerification = {
  doorstepPickup?: DoorstepPickupRecord;
  partnerIntake?: PartnerIntakeRecord;
  custodyStatus?: "with_customer" | "with_rider" | "at_store" | "out_for_delivery" | "delivered";
};

export type PartnerOrder = {
  id: string;
  code: string;
  customerName: string;
  customerPhone: string;
  status: PartnerOrderStatus;
  placedAt: string;
  slot: string;
  address: string;
  itemCount: number;
  amount: number;
  paymentMode: "online" | "cod";
  serviceLabel: string;
  items: PartnerOrderItem[];
  timeline: { id: string; label: string; time: string; done: boolean }[];
  garmentDefects?: GarmentDefect[];
  hasDefectsReported?: boolean;
  bagTag?: string;
  garmentVerification?: GarmentVerification;
  doorstepPiecesVerified?: boolean;
  deliveryFleetMode?: "quickpress_fleet" | "partner_own_fleet" | string;
  usesOwnRiders?: boolean;
  partnerSelfDeliveryPayout?: number;
};

export type PartnerServiceRate = {
  id: string;
  name: string;
  unit: string;
  price: number;
  regularPrice?: number;
  turnaroundHours: number;
  regularSlaHours?: number;
  expressAvailable?: boolean;
  expressPrice?: number;
  expressSlaHours?: number;
  notes?: string;
  enabled: boolean;
  category: BusinessCategory;
  description?: string;
  image?: string;
  pendingApproval?: boolean;
  approvalStatus?: "pending" | "approved" | "rejected";
  rejectionReason?: string;
  pendingChanges?: Record<string, any>;
};

export type EarningsPoint = {
  label: string;
  amount: number;
};

export type EarningsSummary = {
  today: number;
  todayEarnings?: number;
  total?: number;
  week: number;
  month: number;
  pendingPayout: number;
  completedOrders: number;
  avgOrderValue: number;
  trend: EarningsPoint[];
  payouts: {
    id: string;
    date: string;
    amount: number;
    status: "paid" | "processing" | "failed";
    utr: string;
  }[];
};

export type PartnerWalletSummary = {
  availableBalance: number;
  onHold: number;
  lifetimeEarned: number;
  bankLast4: string;
  autoPayout: boolean;
};

export type PartnerWalletTransaction = {
  id: string;
  title: string;
  date: string;
  amount: number;
  direction: "credit" | "debit";
  status: "success" | "pending" | "failed";
  kind: "order-payout" | "settlement" | "penalty" | "incentive" | "withdrawal";
};

export type PartnerProfile = {
  partnerId: string;
  businessName: string;
  name?: string;
  storeName?: string;
  ownerName: string;
  ownerPhone?: string;
  phone: string;
  email: string;
  city: string;
  rating: number;
  totalOrders: number;
  joinedOn: string;
  onTimeRate: number;
  tier: "Bronze" | "Silver" | "Gold" | "Platinum";
  logo?: string;
  logoUrl?: string;
  banner?: string;
  bannerUrl?: string;
  cover?: string;
  image?: string;
  storeImage?: string;
  description?: string;
  category?: string;
  entityType?: "individual_huf" | "company_llp_firm" | string;
  gstRegistrationType?: "unregistered" | "regular" | string;
  gstin?: string;
  partnerType?: "independent" | "regional_chain" | "franchise_collab" | string;
  parentBrandName?: string;
  franchiseNocUrl?: string;
  franchiseNocVerified?: boolean;
  tumbleDryerVerified?: boolean;
  minimumOrderValue?: number;
  deliverySubsidyOwner?: "partner" | "platform" | string;
  address?: string;
  area?: string;
  isVerified?: boolean;
  status?: string;
  isOnline?: boolean;
  isStoreOpen?: boolean;
  acceptingNewOrders?: boolean;
  pauseMode?: string | null;
  pauseReason?: string | null;
  autoResumeAt?: string | null;
  gallery?: string[];
  pan?: string;
  panCard?: string;
  aadhaar?: string;
  aadhaarFront?: string;
  aadhaarBack?: string;
  bankName?: string;
  accountHolder?: string;
  accountNumber?: string;
  ifsc?: string;
  chequePhoto?: string;
  signatureUrl?: string;
  signedByName?: string;
  signedAt?: string;
  agreementVersion?: string;
  kycStatus?: string;
  isOnboarded?: boolean;
  pincode?: string;
  state?: string;
  latitude?: number | null;
  longitude?: number | null;
  ownerPhoto?: string;
  hasPendingApproval?: boolean;
  pendingChangesCount?: number;
  deliveryFleetMode?: "quickpress_fleet" | "partner_own_fleet" | string;
  usesOwnRiders?: boolean;
};

export type BusinessSettings = {
  isStoreOpen: boolean;
  acceptingNewOrders: boolean;
  autoAcceptOrders: boolean;
  expressDelivery: boolean;
  pickupRadiusKm: number;
  deliveryRadiusKm?: number;
  deliveryFleetMode?: "quickpress_fleet" | "partner_own_fleet" | string;
  usesOwnRiders?: boolean;
  servicePincodes?: string[];
  sectors?: string[];
  openingTime: string;
  closingTime: string;
  weeklyOff: string;
  dailyOrderCap: number;
  autoScheduleEnabled?: boolean;
  manualOverride?: boolean;
  manualOverrideAction?: string | null;
  manualOverrideDate?: string | null;
  manualOverrideAt?: string | null;
  scheduleStatusText?: string | null;
  nextScheduledTransition?: string | null;
  pauseMode?: string | null;
  pauseReason?: string | null;
  autoResumeAt?: string | null;
  durationMinutes?: number;
};

export type PartnerNotification = {
  id: string;
  title: string;
  body: string;
  time: string;
  read: boolean;
  kind: "order" | "payout" | "alert" | "promo";
  orderId?: string;
  orderCode?: string;
  category?: string;
};
