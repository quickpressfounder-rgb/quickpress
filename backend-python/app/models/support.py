"""Help Center / support models — Sprint 2.11.

Covers FAQs, FAQ categories, support tickets and the ticket conversation
thread. The message models are deliberately transport agnostic so the same
documents can be pushed over a websocket in a later sprint without a schema
change.
"""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field

TicketCategory = Literal[
    "order",
    "payment",
    "refund",
    "partner-complaint",
    "general",
    "wash-quality",
    "missing-garment",
    "delay",
    "trip",
    "store-partner",
    "customer-issue",
    "vehicle-kyc",
    "app-glitch",
    "payout",
    "payouts",
    "wallet",
    "cod",
    "dispatch",
    "delivery",
    "kyc",
    "app",
    "other",
]

TicketPriority = Literal["low", "medium", "high", "urgent"]

TicketStatus = Literal["open", "in-progress", "awaiting-customer", "resolved", "closed"]

MessageAuthor = Literal["customer", "support", "system", "rider", "partner"]


class TicketLocation(BaseModel):
    lat: float
    lng: float
    address: Optional[str] = None


class FaqCategory(BaseModel):
    id: str
    name: str
    description: str = ""
    icon: str = "life-buoy"
    order: int = 0
    faqCount: int = 0


class Faq(BaseModel):
    id: str
    categoryId: str = "general"
    categoryName: str = ""
    question: str
    answer: str
    tags: List[str] = Field(default_factory=list)
    order: int = 0
    helpfulCount: int = 0


class FaqListResponse(BaseModel):
    items: List[Faq] = Field(default_factory=list)
    total: int = 0
    categories: List[FaqCategory] = Field(default_factory=list)


class FaqCategoriesResponse(BaseModel):
    items: List[FaqCategory] = Field(default_factory=list)
    total: int = 0


class TicketMessage(BaseModel):
    id: str
    ticketId: str
    author: MessageAuthor = "customer"
    authorName: str = ""
    body: str = ""
    attachmentName: Optional[str] = None
    attachmentUrl: Optional[str] = None
    photos: List[str] = Field(default_factory=list)
    location: Optional[TicketLocation] = None
    createdAt: str


class SupportTicket(BaseModel):
    id: str
    ticketNumber: str
    category: TicketCategory = "general"
    categoryLabel: str = "General Issue"
    subject: str = ""
    description: str = ""
    priority: TicketPriority = "medium"
    status: TicketStatus = "open"
    orderId: Optional[str] = None
    orderNumber: Optional[str] = None
    attachmentName: Optional[str] = None
    attachmentUrl: Optional[str] = None
    photos: List[str] = Field(default_factory=list)
    location: Optional[TicketLocation] = None
    messageCount: int = 0
    unreadCount: int = 0
    lastMessageAt: Optional[str] = None
    createdAt: str
    updatedAt: Optional[str] = None
    resolvedAt: Optional[str] = None
    resolvedBy: Optional[str] = None
    resolutionType: Optional[str] = None
    csatRating: Optional[int] = None
    csatFeedback: Optional[str] = None
    diagnosticSnapshot: Optional[Dict[str, Any]] = None
    messages: List[TicketMessage] = Field(default_factory=list)


class TicketListResponse(BaseModel):
    items: List[SupportTicket] = Field(default_factory=list)
    total: int = 0
    openCount: int = 0
    resolvedCount: int = 0


class CreateTicketPayload(BaseModel):
    category: TicketCategory = "general"
    subject: str = Field(min_length=2, max_length=120)
    description: str = Field(default="", max_length=2000)
    priority: TicketPriority = "medium"
    orderId: Optional[str] = Field(default=None, max_length=64)
    attachmentName: Optional[str] = Field(default=None, max_length=160)
    attachmentUrl: Optional[str] = Field(default=None, max_length=1000)
    photos: List[str] = Field(default_factory=list)
    location: Optional[TicketLocation] = None
    callbackRequested: bool = False
    diagnosticSnapshot: Optional[Dict[str, Any]] = None


class TicketReplyPayload(BaseModel):
    body: str = Field(default="", max_length=2000)
    attachmentName: Optional[str] = Field(default=None, max_length=160)
    attachmentUrl: Optional[str] = Field(default=None, max_length=1000)
    photos: List[str] = Field(default_factory=list)
    location: Optional[TicketLocation] = None


class TicketResponse(BaseModel):
    ok: bool = True
    message: str = ""
    ticket: SupportTicket


class QuickDiagnosePayload(BaseModel):
    role: Literal["customer", "partner", "rider"] = "customer"
    issueType: str = Field(min_length=1, max_length=64)
    orderId: Optional[str] = Field(default=None, max_length=64)
    orderNumber: Optional[str] = Field(default=None, max_length=64)
    rideId: Optional[str] = Field(default=None, max_length=64)


class QuickDiagnoseAction(BaseModel):
    id: str
    label: str
    kind: Literal["self_serve", "escalate", "navigate", "phone", "photo_claim"]
    variant: Literal["primary", "secondary", "danger"] = "secondary"
    actionKey: Optional[str] = None
    targetPath: Optional[str] = None
    requiresPhoto: bool = False


class QuickDiagnoseResponse(BaseModel):
    issueType: str
    orderId: Optional[str] = None
    orderNumber: Optional[str] = None
    headline: str
    summary: str
    severity: Literal["info", "warning", "urgent"] = "info"
    facts: List[Dict[str, str]] = Field(default_factory=list)
    canSelfResolve: bool = False
    requiresPhoto: bool = False
    suggestedCategory: str = "order"
    suggestedPriority: TicketPriority = "medium"
    quickReplies: List[str] = Field(default_factory=list)
    actions: List[QuickDiagnoseAction] = Field(default_factory=list)
    snapshot: Dict[str, Any] = Field(default_factory=dict)


class SelfServeActionPayload(BaseModel):
    role: Literal["customer", "partner", "rider"] = "customer"
    actionKey: str = Field(min_length=2, max_length=64)
    orderId: Optional[str] = Field(default=None, max_length=64)
    rideId: Optional[str] = Field(default=None, max_length=64)
    ticketId: Optional[str] = Field(default=None, max_length=64)
    reason: Optional[str] = Field(default=None, max_length=300)


class SelfServeActionResponse(BaseModel):
    ok: bool = True
    actionKey: str
    title: str
    message: str
    resolved: bool = False
    ticketId: Optional[str] = None
    data: Dict[str, Any] = Field(default_factory=dict)


class ResolveTicketPayload(BaseModel):
    rating: Optional[int] = Field(default=None, ge=1, le=5)
    feedback: str = Field(default="", max_length=600)
    resolutionNote: str = Field(default="", max_length=300)
