"""Partner domain models — Sprint 5.2 (MongoDB integration).

These mirror `shared/src/types/partner.ts` byte-for-byte so the
partner-frontend consumes identical payloads from the mock TS server and
FastAPI + MongoDB.
"""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional, Union

from pydantic import BaseModel, Field, ConfigDict

PartnerOrderStatus = Literal[
    "new", "accepted", "picked", "processing", "ready", "delivered", "cancelled"
]

BusinessCategory = Literal["laundry", "dry-clean", "premium", "shoe-care"]


class PartnerOrderItem(BaseModel):
    id: str = ""
    name: str = "Laundry Item"
    qty: int = 1
    price: float = 0


class PartnerOrderTimelineStage(BaseModel):
    id: str = ""
    label: str = ""
    time: str = "—"
    done: bool = False


class PartnerOrderResponse(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str
    code: str = ""
    customerName: str = "Customer"
    customerPhone: str = ""
    status: str = "new"
    canonicalStatus: Optional[str] = None
    statusLabel: Optional[str] = None
    zomatoStage: Optional[str] = None
    placedAt: str = ""
    slot: str = ""
    address: str = ""
    itemCount: int = 1
    amount: float = 0
    paymentMode: str = "cod"
    paymentStatus: Optional[str] = "pending"
    serviceLabel: str = "Laundry"
    dispatchOtp: Optional[str] = ""
    dispatchOtpVerified: bool = False
    dispatchOtpRequired: bool = False
    deliveryFleetMode: str = "quickpress_fleet"
    usesOwnRiders: bool = False
    partnerSelfDeliveryPayout: float = 0.0
    items: List[PartnerOrderItem] = []
    timeline: List[PartnerOrderTimelineStage] = []
    bagTag: Optional[str] = None
    garmentVerification: Optional[Dict[str, Any]] = None
    doorstepPiecesVerified: Optional[bool] = False
    garmentDefects: Optional[List[Dict[str, Any]]] = None
    hasDefectsReported: Optional[bool] = False
    custodyAudit: Optional[Dict[str, Any]] = None
    isAddressMasked: Optional[bool] = False
    partnerId: Optional[str] = None
    partnerAcceptedAt: Optional[str] = None
    partnerAcceptDeadline: Optional[str] = None
    partnerSlaSeconds: Optional[int] = None
    riderAcceptDeadline: Optional[str] = None
    riderSlaSeconds: Optional[int] = None
    cancelledReason: Optional[str] = None
    cancellationReason: Optional[str] = None
    cancelledBy: Optional[str] = None
    slaBreached: Optional[str] = None
    autoCancelled: Optional[bool] = False
    isExpress: Optional[bool] = False
    expressFee: Optional[float] = 0.0
    partnerExpressBonus: Optional[float] = 0.0
    expectedReadyAt: Optional[str] = None
    estimatedReadyAt: Optional[str] = None
    processingStartedAt: Optional[str] = None
    processingEstimateMinutes: Optional[int] = 120
    riderHandoverInitiated: Optional[bool] = False
    partnerAccepted: Optional[bool] = False
    partnerHandoverConfirmed: Optional[bool] = False
    partnerHandoverConfirmedAt: Optional[str] = None
    droppedAtPartnerAt: Optional[str] = None
    droppedAtStoreAt: Optional[str] = None
    receivedAtStoreAt: Optional[str] = None
    pickupCompletedAt: Optional[str] = None
    custody: Optional[str] = None
    processingTimeline: Optional[Dict[str, Any]] = None


class PartnerBagIntakePayload(BaseModel):
    bagTag: Optional[str] = None
    piecesReceived: Optional[int] = None
    hasDiscrepancy: bool = False
    discrepancyType: Optional[str] = None
    notes: Optional[str] = None
    intakeStatus: str = "verified"


class ClosePartnerAccountPayload(BaseModel):
    pan: str = Field(..., description="10-character registered Business PAN number")
    dob: str = Field(..., description="Registered Owner Date of Birth (YYYY-MM-DD or DD-MM-YYYY)")
    reason: Optional[str] = "Store business discontinued"
    confirmAcknowledge: bool = True


class PartnerDeviceSession(BaseModel):
    id: str
    deviceName: str = "Store Terminal"
    browser: str = "Chrome / Web"
    os: str = "Desktop"
    ipAddress: str = "127.0.0.1"
    lastActive: str = ""
    isCurrent: bool = False


class LockSettingsPayload(BaseModel):
    counterLockMinutes: int = 15


class RejectOrderPayload(BaseModel):
    reason: str = ""


class AcceptOrderPayload(BaseModel):
    prepTimeMinutes: int = 20


class PartnerOwnFleetPickupPayload(BaseModel):
    otp: str
    riderName: Optional[str] = None
    riderPhone: Optional[str] = None
    bagTag: Optional[str] = None
    verifiedPieces: Optional[int] = None
    notes: Optional[str] = None


class PartnerOwnFleetOutForDeliveryPayload(BaseModel):
    riderName: Optional[str] = None
    riderPhone: Optional[str] = None


class PartnerOwnFleetDeliverPayload(BaseModel):
    otp: str
    verifiedPieces: Optional[int] = None
    cashCollected: Optional[bool] = None


class PartnerOwnRiderCreatePayload(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    phone: str = Field(..., min_length=10, max_length=20)
    vehicle: Optional[str] = "Store Bike"
    plate: Optional[str] = "Own Fleet"


class PartnerOwnRiderUpdatePayload(BaseModel):
    name: Optional[str] = None
    vehicle: Optional[str] = None
    plate: Optional[str] = None
    isActive: Optional[bool] = None


class PartnerOwnFleetAssignPayload(BaseModel):
    riderId: str = Field(..., min_length=2, max_length=120)


class ExtendTimePayload(BaseModel):
    additionalMinutes: int = 10
    reason: str = "Laundry processing requires extra time"


class WalkInOrderItem(BaseModel):
    id: str = "item"
    name: str = "Garment"
    qty: int = 1
    price: float = 0


class WalkInOrderCreatePayload(BaseModel):
    customerName: str
    customerPhone: str
    serviceTier: str = "wash_iron"
    items: List[WalkInOrderItem] = Field(default_factory=list)
    itemsSummary: Optional[str] = None
    amount: float
    paymentMode: str = "cash"
    bagTagToken: Optional[str] = None
    eta: Optional[str] = None



class PartnerProfileResponse(BaseModel):
    partnerId: str
    id: Optional[str] = None
    businessName: str = "QuickPress Partner Store"
    ownerName: str = "Partner"
    phone: str = ""
    email: str = ""
    city: str = "Kasganj"
    rating: float = 5.0
    totalOrders: int = 0
    joinedOn: str = "August 2026"
    onTimeRate: float = 98.5
    tier: Literal["Bronze", "Silver", "Platinum", "Gold"] = "Silver"
    isVerified: bool = False
    entityType: Optional[str] = "individual_huf"
    gstRegistrationType: Optional[str] = "unregistered"
    is_gst_registered: Optional[bool] = False
    deliveryFleetMode: str = "quickpress_fleet"
    usesOwnRiders: bool = False
    partnerType: Optional[str] = "independent"
    parentBrandName: Optional[str] = None
    franchiseNocUrl: Optional[str] = None
    franchiseNocVerified: bool = False
    tumbleDryerVerified: bool = False
    minimumOrderValue: Optional[float] = None
    deliverySubsidyOwner: Optional[str] = "partner"
    status: str = "pending"
    isOnline: bool = True
    isStoreOpen: bool = True
    acceptingNewOrders: bool = True
    pauseMode: Optional[str] = None
    pauseReason: Optional[str] = None
    autoResumeAt: Optional[str] = None
    logo: Optional[str] = None
    logoUrl: Optional[str] = None
    banner: Optional[str] = None
    bannerUrl: Optional[str] = None
    cover: Optional[str] = None
    image: Optional[str] = None
    description: Optional[str] = None
    category: Optional[str] = None
    gstin: Optional[str] = None
    address: Optional[str] = None
    area: Optional[str] = None
    gallery: List[str] = []
    pan: Optional[str] = None
    panCard: Optional[str] = None
    aadhaar: Optional[str] = None
    aadhaarFront: Optional[str] = None
    aadhaarBack: Optional[str] = None
    bankName: Optional[str] = None
    accountHolder: Optional[str] = None
    accountNumber: Optional[str] = None
    ifsc: Optional[str] = None
    chequePhoto: Optional[str] = None
    signatureUrl: Optional[str] = None
    signedByName: Optional[str] = None
    signedAt: Optional[str] = None
    agreementVersion: Optional[str] = None
    kycStatus: Optional[str] = None
    isOnboarded: Optional[bool] = None
    pincode: Optional[str] = None
    state: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    lat: Optional[float] = None
    lng: Optional[float] = None
    ownerPhoto: Optional[str] = None
    hasPendingApproval: Optional[bool] = False
    pendingChangesCount: Optional[int] = 0

    def model_post_init(self, __context: any) -> None:
        if not self.id:
            self.id = self.partnerId
        if not self.logo and self.logoUrl:
            self.logo = self.logoUrl
        if not self.logoUrl and self.logo:
            self.logoUrl = self.logo
        if not self.banner and self.bannerUrl:
            self.banner = self.bannerUrl
        if not self.bannerUrl and self.banner:
            self.bannerUrl = self.banner
        if not self.cover and (self.banner or self.bannerUrl):
            self.cover = self.banner or self.bannerUrl
        if not self.image and (self.logo or self.logoUrl):
            self.image = self.logo or self.logoUrl


class PartnerProfileUpdate(BaseModel):
    businessName: Optional[str] = None
    ownerName: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    city: Optional[str] = None
    description: Optional[str] = None
    category: Optional[str] = None
    entityType: Optional[str] = None
    gstRegistrationType: Optional[str] = None
    gstin: Optional[str] = None
    deliveryFleetMode: Optional[str] = None
    usesOwnRiders: Optional[bool] = None
    partnerType: Optional[str] = None
    parentBrandName: Optional[str] = None
    franchiseNocUrl: Optional[str] = None
    tumbleDryerVerified: Optional[bool] = None
    deliverySubsidyOwner: Optional[str] = None
    address: Optional[str] = None
    area: Optional[str] = None
    pincode: Optional[str] = None
    state: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    lat: Optional[float] = None
    lng: Optional[float] = None
    logo: Optional[str] = None
    logoUrl: Optional[str] = None
    banner: Optional[str] = None
    bannerUrl: Optional[str] = None
    cover: Optional[str] = None
    image: Optional[str] = None
    gallery: Optional[List[str]] = None


class BusinessSettingsResponse(BaseModel):
    isStoreOpen: bool = True
    acceptingNewOrders: bool = True
    autoAcceptOrders: bool = True
    expressDelivery: bool = True
    pickupRadiusKm: int = 8
    deliveryRadiusKm: int = 10
    deliveryFleetMode: str = "quickpress_fleet"
    usesOwnRiders: bool = False
    servicePincodes: List[str] = Field(default_factory=list)
    sectors: List[str] = Field(default_factory=list)
    openingTime: str = "08:00"
    closingTime: str = "21:00"
    weeklyOff: str = "None"
    dailyOrderCap: int = 50
    autoScheduleEnabled: bool = True
    manualOverride: bool = False
    manualOverrideAction: Optional[str] = None
    manualOverrideDate: Optional[str] = None
    pauseMode: Optional[str] = None
    pauseReason: Optional[str] = None
    autoResumeAt: Optional[str] = None
    manualOverrideAt: Optional[str] = None
    scheduleStatusText: Optional[str] = None
    nextScheduledTransition: Optional[str] = None
    pauseMode: Optional[str] = None
    pauseReason: Optional[str] = None
    autoResumeAt: Optional[str] = None


class BusinessSettingsUpdate(BaseModel):
    isStoreOpen: Optional[bool] = None
    acceptingNewOrders: Optional[bool] = None
    autoAcceptOrders: Optional[bool] = None
    expressDelivery: Optional[bool] = None
    pickupRadiusKm: Optional[int] = None
    deliveryRadiusKm: Optional[int] = None
    deliveryFleetMode: Optional[str] = None
    usesOwnRiders: Optional[bool] = None
    servicePincodes: Optional[List[str]] = None
    sectors: Optional[List[str]] = None
    openingTime: Optional[str] = None
    closingTime: Optional[str] = None
    weeklyOff: Optional[str] = None
    dailyOrderCap: Optional[int] = None
    autoScheduleEnabled: Optional[bool] = None
    manualOverride: Optional[bool] = None
    manualOverrideAction: Optional[str] = None
    manualOverrideDate: Optional[str] = None
    pauseMode: Optional[str] = None
    pauseReason: Optional[str] = None
    autoResumeAt: Optional[str] = None


class PartnerServiceResponse(BaseModel):
    id: str
    name: str = "Standard Service"
    unit: str = "kg"
    price: int = 0
    turnaroundHours: int = 24
    enabled: bool = True
    category: str = "laundry"
    categoryId: str = ""
    masterServiceId: str = ""
    description: str = ""
    image: str = ""
    minQuantity: int = 1
    expressAvailable: bool = False
    pendingApproval: bool = False
    approvalStatus: str = "approved"
    rejectionReason: Optional[str] = None
    pendingChanges: Optional[Dict[str, Any]] = None


class PartnerServiceCreate(BaseModel):
    name: str
    unit: str = "kg"
    price: int
    turnaroundHours: int = 24
    enabled: bool = True
    category: str = "laundry"
    categoryId: str = ""
    masterServiceId: str = ""
    description: str = ""
    image: str = ""
    minQuantity: int = 1
    expressAvailable: bool = False
    pendingApproval: Optional[bool] = None
    approvalStatus: Optional[str] = None


class PartnerServiceUpdate(BaseModel):
    name: Optional[str] = None
    unit: Optional[str] = None
    price: Optional[int] = None
    turnaroundHours: Optional[int] = None
    enabled: Optional[bool] = None
    category: Optional[str] = None
    categoryId: Optional[str] = None
    description: Optional[str] = None
    image: Optional[str] = None
    minQuantity: Optional[int] = None
    expressAvailable: Optional[bool] = None
    pendingApproval: Optional[bool] = None
    approvalStatus: Optional[str] = None
    rejectionReason: Optional[str] = None
    pendingChanges: Optional[Dict[str, Any]] = None


class PartnerDashboardResponse(BaseModel):
    newOrders: int
    inProgress: int
    readyForDelivery: int
    delivered: int
    earningsToday: int


class PartnerEarningsResponse(BaseModel):
    total: int
    orders: int
    grossSales: Optional[int] = None
    commissionDeducted: Optional[int] = None
    commissionRate: Optional[float] = None
    tcsDeducted: Optional[int] = None


class PartnerWalletResponse(BaseModel):
    accountId: str
    balance: float
    cashbackBalance: float = 0.0
    rewardPoints: int = 0
    referralCode: str = ""
    referralEarned: float = 0.0
    onHold: float = 0.0
    lifetimeEarned: float = 0.0
    bankLast4: str = ""
    autoPayout: bool = True


class PartnerWalletTransactionResponse(BaseModel):
    id: str
    title: str
    date: str
    amount: float
    direction: Literal["credit", "debit"]
    status: Literal["success", "pending", "failed"]
    kind: str


class WithdrawPayload(BaseModel):
    amount: float


class PartnerReviewResponse(BaseModel):
    id: str
    partnerId: str
    customerName: str
    rating: float
    comment: str
    date: str
    reply: Optional[str] = None
    repliedAt: Optional[str] = None
    orderId: Optional[str] = None
    orderCode: Optional[str] = None
    serviceName: Optional[str] = None
    tags: Optional[List[str]] = None


class PartnerNotificationResponse(BaseModel):
    id: str
    title: str
    body: str
    date: str
    read: bool = False
    kind: str = "alert"
    category: Optional[str] = "system"
    orderId: Optional[str] = None
    orderCode: Optional[str] = None


class OnboardingPayload(BaseModel):
    businessName: str
    ownerName: str
    firstName: Optional[str] = None
    lastName: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    isEmailVerified: Optional[bool] = False
    category: BusinessCategory = "laundry"
    entityType: Optional[str] = "individual_huf"
    gstRegistrationType: Optional[str] = "unregistered"
    gstin: Optional[str] = ""
    address: str = ""
    city: str = ""
    state: Optional[str] = "Uttar Pradesh"
    area: Optional[str] = ""
    pincode: Optional[str] = ""
    servicePincodes: List[str] = Field(default_factory=list)
    sectors: List[str] = Field(default_factory=list)
    openingTime: Optional[str] = "08:00"
    closingTime: Optional[str] = "21:00"
    weeklyOff: Optional[str] = "None"
    emergencyClosing: Optional[str] = None
    services: List[Union[str, Dict[str, Any]]] = []
    pickupRadiusKm: Optional[int] = 10
    deliveryRadiusKm: Optional[int] = 10
    deliveryFleetMode: Optional[str] = "quickpress_fleet"
    usesOwnRiders: Optional[bool] = False
    partnerType: Optional[str] = "independent"
    parentBrandName: Optional[str] = None
    franchiseNocUrl: Optional[str] = None
    tumbleDryerVerified: Optional[bool] = False
    minimumOrderValue: Optional[float] = None
    deliverySubsidyOwner: Optional[str] = None
    pan: Optional[str] = ""
    aadhaar: Optional[str] = ""
    experience: Optional[str] = ""
    ownerPhoto: Optional[str] = None
    aadhaarFront: Optional[str] = None
    aadhaarBack: Optional[str] = None
    panCard: Optional[str] = None
    chequePhoto: Optional[str] = None
    gender: Optional[str] = None
    dob: Optional[str] = None
    alternatePhone: Optional[str] = None
    servicePrices: Optional[Dict[str, Union[int, float]]] = Field(default_factory=dict)
    serviceTurnarounds: Optional[Dict[str, int]] = Field(default_factory=dict)
    serviceUnits: Optional[Dict[str, str]] = Field(default_factory=dict)
    serviceConfigs: Optional[Dict[str, Dict[str, Any]]] = Field(default_factory=dict)
    accountHolder: Optional[str] = ""
    bankName: Optional[str] = ""
    accountNumber: Optional[str] = ""
    ifsc: Optional[str] = ""
    logo: Optional[str] = None
    banner: Optional[str] = None
    gallery: List[str] = []
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    agreementSigned: Optional[bool] = False
    signatureUrl: Optional[str] = None
    signedAt: Optional[str] = None
    signedByName: Optional[str] = None
    agreementVersion: Optional[str] = "QP-SLA-2026.4"
    agreementSignature: Optional[Dict[str, Any]] = None
    referral_code: Optional[str] = None
    referralCode: Optional[str] = None
    devicePermissions: Optional[Dict[str, Any]] = None


class OnboardingResponse(BaseModel):
    partnerId: str
    phone: str
    businessName: str
    isVerified: bool
    isOnboarded: bool
    agreementStatus: Optional[str] = "PENDING_SIGNATURE"
    agreementToken: Optional[str] = None
    agreementSigningUrl: Optional[str] = None
