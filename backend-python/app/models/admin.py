"""Admin domain models — Sprint 5.2 (MongoDB integration).

Loose, additive pydantic models for request bodies used by the admin panel.
Most list/detail responses are returned as plain dicts (mirroring the mock
TS server's untyped JSON shapes) so the admin-frontend receives byte-for-byte
compatible payloads without over-constraining fields that differ per screen.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Union

from pydantic import BaseModel, Field


class AssignRiderPayload(BaseModel):
    riderId: str


class AssignPartnerPayload(BaseModel):
    partnerId: str


class CancelOrderPayload(BaseModel):
    reason: Optional[str] = None


class UpdateOrderStatusPayload(BaseModel):
    status: str
    reason: Optional[str] = None
    markPaymentPaid: Optional[bool] = None
    paymentMethod: Optional[str] = None
    collectedBy: Optional[str] = None
    transactionRef: Optional[str] = None


class MarkOrderPaymentPaidPayload(BaseModel):
    paymentMethod: str = "cash"
    collectedBy: str = "rider"
    transactionRef: Optional[str] = None
    reason: Optional[str] = None


class AdjustCustomerWalletPayload(BaseModel):
    amount: float
    reason: str


class AdjustCustomerLoyaltyPayload(BaseModel):
    points: int
    reason: str


class AddCustomerNotePayload(BaseModel):
    note: str


class UpdateCustomerTagsPayload(BaseModel):
    tags: List[str]


class SendCustomerNotificationPayload(BaseModel):
    title: str
    body: str
    channel: Optional[str] = "push"


class SuspendPartnerPayload(BaseModel):
    reason: str
    startDate: Optional[str] = None
    endDate: Optional[str] = None
    internalNote: Optional[str] = None


class BlockPartnerPayload(BaseModel):
    reason: str
    internalNote: Optional[str] = None


class UpdatePartnerKycPayload(BaseModel):
    status: str
    reason: Optional[str] = None


class UpdatePartnerCommissionPayload(BaseModel):
    commissionRate: float
    serviceRates: Optional[Dict[str, float]] = None


class AdjustPartnerWalletPayload(BaseModel):
    amount: float
    reason: str
    type: Optional[str] = "credit"
    kind: Optional[str] = None


class AddPartnerNotePayload(BaseModel):
    note: str


class UpdatePartnerTagsPayload(BaseModel):

    tags: List[str]


class SendPartnerNotificationPayload(BaseModel):

    title: str
    body: str
    category: Optional[str] = "operational"


class CouponPayload(BaseModel):
    model_config = {"extra": "allow"}

    code: Optional[str] = None
    type: Optional[str] = "percentage"  # percentage | flat | free_delivery
    value: Optional[Union[str, float, int]] = None
    discountPct: Optional[float] = 0.0
    maxDiscount: Optional[float] = None
    flatDiscount: Optional[float] = 0.0
    minOrder: Optional[float] = 0.0
    description: Optional[str] = None
    cities: Optional[List[str]] = Field(default_factory=list)
    pincodes: Optional[List[str]] = Field(default_factory=list)
    audience: Optional[str] = "All Users"  # All Users | New Customers | Returning Customers | VIP Members
    perUserLimit: Optional[int] = 1
    limit: Optional[int] = 500
    startDate: Optional[str] = None
    expiry: Optional[str] = None
    validTill: Optional[str] = None
    status: Optional[str] = "Active"  # Active | Paused | Expired | Scheduled
    badge: Optional[str] = None
    discount: Optional[str] = None

class CreatePartnerPayload(BaseModel):
    businessName: str
    ownerName: str
    phone: str
    email: Optional[str] = None
    city: str
    zone: Optional[str] = "Main Zone"
    address: Optional[str] = None
    entityType: Optional[str] = "individual_huf"
    gstRegistrationType: Optional[str] = "unregistered"
    gstin: Optional[str] = None
    pan: Optional[str] = None
    commissionRate: Optional[float] = 18.0
    deliveryFleetMode: Optional[str] = "quickpress_fleet"
    usesOwnRiders: Optional[bool] = False
    partnerType: Optional[str] = "independent"
    parentBrandName: Optional[str] = None
    franchiseNocUrl: Optional[str] = None
    franchiseNocVerified: Optional[bool] = False
    tumbleDryerVerified: Optional[bool] = False
    minimumOrderValue: Optional[float] = None
    deliverySubsidyOwner: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    lat: Optional[float] = None
    lng: Optional[float] = None


class AdminPartnerUpdatePayload(BaseModel):

    businessName: Optional[str] = None
    ownerName: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    area: Optional[str] = None
    pincode: Optional[str] = None
    pan: Optional[str] = None
    aadhaar: Optional[str] = None
    entityType: Optional[str] = None
    gstRegistrationType: Optional[str] = None
    gstin: Optional[str] = None
    deliveryFleetMode: Optional[str] = None
    usesOwnRiders: Optional[bool] = None
    partnerType: Optional[str] = None
    parentBrandName: Optional[str] = None
    franchiseNocUrl: Optional[str] = None
    franchiseNocVerified: Optional[bool] = None
    tumbleDryerVerified: Optional[bool] = None
    minimumOrderValue: Optional[float] = None
    deliverySubsidyOwner: Optional[str] = None
    experience: Optional[str] = None
    bankName: Optional[str] = None
    accountHolder: Optional[str] = None
    accountNumber: Optional[str] = None
    ifsc: Optional[str] = None
    openingTime: Optional[str] = None
    closingTime: Optional[str] = None
    weeklyOff: Optional[str] = None
    pickupRadiusKm: Optional[int] = None
    deliveryRadiusKm: Optional[int] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    lat: Optional[float] = None
    lng: Optional[float] = None
    status: Optional[str] = None
    isVerified: Optional[bool] = None


class AdminRiderUpdatePayload(BaseModel):
    fullName: Optional[str] = None
    name: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    pincode: Optional[str] = None
    zone: Optional[str] = None
    fatherName: Optional[str] = None
    dob: Optional[str] = None
    gender: Optional[str] = None
    address: Optional[str] = None
    emergencyContactName: Optional[str] = None
    emergencyContactPhone: Optional[str] = None
    vehicleType: Optional[str] = None
    vehicleNumber: Optional[str] = None
    vehicle: Optional[str] = None
    plate: Optional[str] = None
    dlNumber: Optional[str] = None
    dlExpiry: Optional[str] = None
    rcNumber: Optional[str] = None
    insuranceNumber: Optional[str] = None
    insuranceValidTill: Optional[str] = None
    pollutionExpiry: Optional[str] = None
    aadhaar: Optional[str] = None
    pan: Optional[str] = None
    accountHolder: Optional[str] = None
    bankName: Optional[str] = None
    accountNumber: Optional[str] = None
    accountLast4: Optional[str] = None
    ifsc: Optional[str] = None
    upiId: Optional[str] = None
    codLimit: Optional[float] = None
    riderType: Optional[str] = None
    employerPartnerId: Optional[str] = None
    assignedPincodes: Optional[List[str]] = None
    status: Optional[str] = None
    kycStatus: Optional[str] = None
    isOnline: Optional[bool] = None
    model_config = {"extra": "allow"}


class AdjustRiderWalletPayload(BaseModel):
    amount: float
    reason: str
    isCodSettlement: Optional[bool] = False
    type: Optional[str] = "credit"


class BlockRiderPayload(BaseModel):
    reason: Optional[str] = "Permanent compliance or safety block"


class RiderChangeRequestDecisionPayload(BaseModel):
    reason: Optional[str] = None


class VerifyRiderDocumentPayload(BaseModel):
    status: str
    reason: Optional[str] = None


class AddRiderNotePayload(BaseModel):
    note: str


class SendRiderNotificationPayload(BaseModel):
    title: str
    body: str


class StaffPayload(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    password: Optional[str] = None
    role: Optional[str] = None
    scope: Optional[str] = None
    allCities: Optional[bool] = None
    allowedCities: Optional[List[str]] = None
    allowedPincodes: Optional[List[str]] = None
    permissions: Optional[List[str]] = None
    status: Optional[str] = None
    sendInviteEmail: Optional[bool] = True


class StaffPermissionsPayload(BaseModel):
    permissions: List[str]
    allCities: Optional[bool] = None
    allowedCities: Optional[List[str]] = None
    allowedPincodes: Optional[List[str]] = None
    scope: Optional[str] = None


class StaffStatusPayload(BaseModel):
    status: str
    reason: Optional[str] = None


class StaffRegisterPayload(BaseModel):
    name: str = Field(..., min_length=2)
    email: str = Field(..., min_length=5)
    phone: Optional[str] = None
    password: str = Field(..., min_length=6)
    role: Optional[str] = "Operations Admin"
    scope: Optional[str] = "All India Hubs"


class StaffVerifyEmailPayload(BaseModel):
    email: str
    otp: str


class AdminLoginPayload(BaseModel):
    email: str
    password: str


class Admin2FAPayload(BaseModel):
    challengeId: str
    otp: str



class CityPayload(BaseModel):
    city: Optional[str] = None
    name: Optional[str] = None
    state: Optional[str] = None
    country: Optional[str] = "India"
    areas: Optional[int] = None
    pickupRadius: Optional[str] = None
    deliveryRadiusKm: Optional[float] = None
    baseDeliveryFee: Optional[float] = None
    surgeMultiplier: Optional[float] = None
    tier: Optional[str] = "Tier-2"
    status: Optional[str] = "Live"
    pincodes: Optional[List[str]] = None
    zones: Optional[List[dict]] = None
    model_config = {"extra": "allow"}



class ServicePayload(BaseModel):
    name: Optional[str] = None
    categoryId: Optional[str] = None
    category: Optional[str] = None
    unit: Optional[str] = None
    price: Optional[float] = None
    image: Optional[str] = None
    icon: Optional[str] = None
    description: Optional[str] = None
    turnaroundHours: Optional[int] = None
    sla: Optional[str] = None
    status: Optional[str] = None
    popular: Optional[bool] = None
    minQuantity: Optional[int] = None
    expressAvailable: Optional[bool] = None
    expressPrice: Optional[float] = None
    syncToPartners: Optional[bool] = None
    partnerManaged: Optional[bool] = True


class CategoryPayload(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    icon: Optional[str] = None
    status: Optional[str] = None
    sortOrder: Optional[int] = None
    image: Optional[str] = None


class BulkServiceActionPayload(BaseModel):
    serviceIds: List[str]
    action: str  # "activate" | "deactivate" | "sync" | "delete"
    overridePrice: Optional[bool] = False


class PromoteRecordedServicePayload(BaseModel):
    name: str
    category: Optional[str] = "Garment Care"
    unit: Optional[str] = "pc"
    price: Optional[float] = 0.0
    turnaroundHours: Optional[int] = 24
    syncToPartners: Optional[bool] = False


class CreateSupportTicketPayload(BaseModel):
    subject: str
    description: Optional[str] = None
    role: Optional[str] = "Customer"
    raisedBy: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    userId: Optional[str] = None
    partnerId: Optional[str] = None
    riderId: Optional[str] = None
    priority: Optional[str] = "Medium"
    category: Optional[str] = "General Issue"
    legalType: Optional[str] = None
    statutoryDeadline: Optional[str] = None
    fraudReportId: Optional[str] = None
    evidenceUrl: Optional[str] = None
    photos: Optional[List[str]] = None
    refOrder: Optional[str] = None
    city: Optional[str] = None
    assignee: Optional[str] = "Lead Admin"


class SupportReplyPayload(BaseModel):
    body: Optional[str] = ""
    isInternal: Optional[bool] = False
    attachmentUrl: Optional[str] = None
    photos: Optional[List[str]] = None
    attachmentName: Optional[str] = None


class SupportStatusPayload(BaseModel):
    status: str = "closed"
    resolutionReason: Optional[str] = None
    resolutionNotes: Optional[str] = None


class SupportAssignPayload(BaseModel):
    assignee: str


class SupportCompensatePayload(BaseModel):
    amount: float
    reason: Optional[str] = None


class BroadcastPayload(BaseModel):
    audience: Optional[str] = "All"
    audiences: Optional[List[str]] = None
    recipientIds: Optional[List[str]] = None
    title: Optional[str] = None
    message: Optional[str] = None
    category: Optional[str] = None
    channel: Optional[str] = None
    city: Optional[str] = "all"
    pincode: Optional[str] = "all"
    area: Optional[str] = "all"
    segment: Optional[str] = "all"
    partnerType: Optional[str] = "all"
    riderType: Optional[str] = "all"
    couponCode: Optional[str] = None
    deepLink: Optional[str] = None
    imageUrl: Optional[str] = None
    priority: Optional[str] = "normal"


class RoleCommunicationSendPayload(BaseModel):
    channel: str  # push | whatsapp | sms | email
    mode: str = "individual"  # individual | bulk
    recipientIds: Optional[List[str]] = None
    city: Optional[str] = "all"
    pincode: Optional[str] = "all"
    segment: Optional[str] = "all"
    q: Optional[str] = ""
    messageType: Optional[str] = "Direct"
    title: Optional[str] = ""
    subject: Optional[str] = ""
    body: str
    couponCode: Optional[str] = None
    ctaUrl: Optional[str] = None
    cc: Optional[str] = None


class SettingsUpdatePayload(BaseModel):
    model_config = {"extra": "allow"}
