"""Pydantic v2 request/response models. Mirrored by hand in frontend/src/lib/types.ts."""

from datetime import date
from typing import Literal, Optional

from pydantic import BaseModel, EmailStr, Field, field_validator

from lib.security import normalize_mobile


class CartItem(BaseModel):
    ticket_type_id: str
    quantity: int = Field(ge=1, le=50)


class CustomerIn(BaseModel):
    customer_name: str = Field(min_length=2, max_length=80)
    customer_mobile: str
    customer_email: Optional[EmailStr] = None

    @field_validator("customer_name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = " ".join(v.split())
        if any(ch in v for ch in "<>{}"):
            raise ValueError("Name contains invalid characters")
        return v

    @field_validator("customer_mobile")
    @classmethod
    def _mobile(cls, v: str) -> str:
        return normalize_mobile(v)


class BookingCreate(CustomerIn):
    items: list[CartItem] = Field(min_length=1, max_length=20)
    confirmed: Literal[True]


class BookingCreated(BaseModel):
    reference: str
    access_key: str
    total_amount: float


class PublicItem(BaseModel):
    ticket_type_name: str
    unit_price: float
    quantity: int
    subtotal: float


class PublicBooking(BaseModel):
    reference: str
    customer_name: str
    status: str
    source: str
    items: list[PublicItem]
    subtotal: float
    tax_amount: float
    fee_amount: float
    total_amount: float
    payment_status: Optional[str] = None
    submitted_utr: Optional[str] = None
    rejection_reason: Optional[str] = None
    upi_id: Optional[str] = None
    upi_payee_name: Optional[str] = None
    upi_qr_url: Optional[str] = None
    payment_instructions: Optional[str] = None
    event_name: str
    ticket_path: Optional[str] = None


class PublicTicket(BaseModel):
    ticket_code: str
    ticket_type_name: str
    status: str
    qr_payload: Optional[str] = None
    checked_in_at: Optional[str] = None


class TicketBundle(BaseModel):
    reference: str
    customer_name: str
    event_name: str
    event_date: Optional[str] = None
    start_time: Optional[str] = None
    venue_name: Optional[str] = None
    venue_address: Optional[str] = None
    logo_url: Optional[str] = None
    tickets: list[PublicTicket]


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=200)


class AdminMe(BaseModel):
    id: str
    email: str
    full_name: Optional[str] = None


class ReasonIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class ApproveIn(BaseModel):
    remarks: Optional[str] = Field(default=None, max_length=500)


class RefundIn(BaseModel):
    amount: float = Field(gt=0)
    refund_date: date
    reference: Optional[str] = Field(default=None, max_length=100)
    remarks: Optional[str] = Field(default=None, max_length=500)


class WalkinIn(CustomerIn):
    items: list[CartItem] = Field(min_length=1, max_length=20)
    payment_method: Literal["CASH", "UPI"]
    amount_received: float = Field(ge=0)
    utr: Optional[str] = Field(default=None, max_length=40)
    remarks: Optional[str] = Field(default=None, max_length=500)
    confirm_now: bool = True


class CheckinIn(BaseModel):
    code: str = Field(min_length=4, max_length=200)
    counter_id: str


class CheckinResult(BaseModel):
    result: Literal["SUCCESS", "DUPLICATE", "INVALID", "REVOKED", "NOT_CONFIRMED"]
    message: str
    ticket_code: Optional[str] = None
    customer_name: Optional[str] = None
    ticket_type_name: Optional[str] = None
    booking_reference: Optional[str] = None
    checked_in_at: Optional[str] = None
    counter_name: Optional[str] = None
    previous_checked_in_at: Optional[str] = None
    previous_counter_name: Optional[str] = None
    previous_admin_email: Optional[str] = None


class TicketTypeIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    description: Optional[str] = Field(default=None, max_length=500)
    price: float = Field(ge=0, le=1_000_000)
    is_active: bool = True
    sort_order: int = 0


class CounterIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    is_active: bool = True


class EventSettingsIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    tagline: Optional[str] = None
    description: Optional[str] = None
    logo_url: Optional[str] = None
    hero_image_url: Optional[str] = None
    event_date: Optional[date] = None
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    venue_name: Optional[str] = None
    venue_address: Optional[str] = None
    maps_url: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    whatsapp_number: Optional[str] = None
    upi_id: Optional[str] = Field(default=None, pattern=r"^$|^[A-Za-z0-9._\-]+@[A-Za-z]+$", max_length=120)
    upi_payee_name: Optional[str] = None
    upi_qr_url: Optional[str] = None
    payment_instructions: Optional[str] = None
    booking_prefix: str = Field(pattern=r"^[A-Z0-9]{2,8}$")
    tax_percent: float = Field(ge=0, le=100)
    convenience_fee: float = Field(ge=0)
    content: dict = Field(default_factory=dict)  # highlights, agenda, socials, gallery, about_title
