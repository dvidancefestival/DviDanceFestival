// Hand-written mirrors of backend/models/schemas.py and the admin dict responses. Keep in sync.

export interface TicketType { id: string; name: string; description: string | null; price: number; is_active?: boolean; sort_order?: number }

export interface EventInfo {
  id: string; slug: string; name: string; tagline: string | null; description: string | null;
  logo_url: string | null; hero_image_url: string | null; event_date: string | null; start_time: string | null; end_time: string | null;
  venue_name: string | null; venue_address: string | null; maps_url: string | null; contact_email: string | null;
  contact_phone: string | null; whatsapp_number: string | null; upi_id: string | null; upi_payee_name: string | null;
  upi_qr_url: string | null; payment_instructions: string | null; booking_prefix: string; tax_percent: number; convenience_fee: number;
}

export interface Highlight { title: string; text: string }
export interface AgendaItem { time: string; title: string; text?: string }
export interface Socials { instagram?: string; facebook?: string; youtube?: string; x?: string; website?: string }
export interface SiteContent { highlights?: Highlight[]; agenda?: AgendaItem[]; socials?: Socials; about_title?: string; gallery?: string[] }

export interface PublicEvent { event: EventInfo; content: SiteContent; ticket_types: TicketType[]; missing: string[] }

export interface CartItem { ticket_type_id: string; quantity: number }
export interface BookingCreate { customer_name: string; customer_mobile: string; customer_email: string | null; items: CartItem[]; confirmed: true }
export interface BookingCreated { reference: string; access_key: string; total_amount: number }

export interface PublicItem { ticket_type_name: string; unit_price: number; quantity: number; subtotal: number }
export interface PublicBooking {
  reference: string; customer_name: string; status: string; source: string; items: PublicItem[];
  subtotal: number; tax_amount: number; fee_amount: number; total_amount: number;
  payment_status: string | null; submitted_utr: string | null; rejection_reason: string | null;
  upi_id: string | null; upi_payee_name: string | null; upi_qr_url: string | null; payment_instructions: string | null;
  event_name: string; ticket_path: string | null;
}

export interface PublicTicket { ticket_code: string; ticket_type_name: string; status: string; qr_payload: string | null; checked_in_at: string | null }
export interface TicketBundle {
  reference: string; customer_name: string; event_name: string; event_date: string | null; start_time: string | null;
  venue_name: string | null; venue_address: string | null; logo_url: string | null; tickets: PublicTicket[];
}

export interface AdminMe { id: string; email: string; full_name: string | null }

export interface CheckinResult {
  result: "SUCCESS" | "DUPLICATE" | "INVALID" | "REVOKED" | "NOT_CONFIRMED"; message: string;
  ticket_code: string | null; customer_name: string | null; ticket_type_name: string | null; booking_reference: string | null;
  checked_in_at: string | null; counter_name: string | null; previous_checked_in_at: string | null;
  previous_counter_name: string | null; previous_admin_email: string | null;
}

export interface BookingRow {
  id: string; reference: string; customer_name: string; customer_mobile: string; customer_email: string | null; source: string;
  status: string; total_amount: number; created_at: string; passes: number; payment_status: string | null;
  valid_tickets: number; checked_in: number; msg_failures: number;
}

export interface Refund { id: string; amount: number; refund_date: string; reference: string | null; remarks: string | null; recorded_by_email: string; created_at: string }
export interface PaymentRow {
  id: string; booking_id: string; method: string; utr: string | null; amount: number; status: string; submitted_at: string | null;
  verified_at: string | null; rejection_reason: string | null; refunded_amount: number; remarks: string | null; has_screenshot: boolean;
  verified_by_email: string | null; reference?: string; customer_name?: string; customer_mobile?: string; total_amount?: number;
  source?: string; booking_status?: string; utr_duplicates?: number; refunds?: Refund[];
}

export interface TicketRow {
  id: string; ticket_code: string; status: string; generated_at: string; checked_in_at: string | null; revoke_reason: string | null;
  ticket_type_name: string; booking_id?: string; reference?: string; customer_name?: string; customer_mobile?: string;
  source?: string; counter_name?: string | null; seq?: number;
}

export interface MessageJob {
  id: string; booking_id: string | null; message_type: string; recipient: string; status: string; attempts: number;
  last_error: string | null; created_at: string; updated_at: string; reference?: string; customer_name?: string;
  delivery_status?: string | null; provider_message_id?: string | null; next_attempt_at?: string;
}

export interface HistoryRow { id: number; from_status: string | null; to_status: string; reason: string | null; admin_email: string | null; created_at: string }
export interface AuditRow { id: number; admin_email: string | null; action: string; entity_type: string; entity_id: string | null; metadata: Record<string, unknown> | null; created_at: string }

export interface BookingDetail {
  booking: BookingRow & { subtotal: number; tax_amount: number; fee_amount: number; cancel_reason: string | null; remarks: string | null };
  items: PublicItem[]; payments: PaymentRow[]; tickets: TicketRow[]; messages: MessageJob[];
  history: HistoryRow[]; audit: AuditRow[]; links: { payment: string; ticket: string | null };
}

export interface Counter { id: string; name: string; is_active: boolean }

export interface Dashboard {
  kpis: { total_bookings: number; tickets_sold: number; confirmed_bookings: number; pending_payments: number; awaiting_verification: number;
    rejected_payments: number; verified_collections: number; walkins: number; checked_in: number; whatsapp_failures: number };
  by_day: { day: string; bookings: number; revenue: number }[];
  source: { source: string; count: number }[];
  categories: { name: string; passes: number; value: number }[];
  payment_status: { status: string; count: number }[];
  checkin_hours: { hour: string; count: number }[];
}

export interface MessagesResponse { configured: boolean; config: Record<string, boolean>; jobs: MessageJob[] }

export interface AdminSettings {
  event: EventInfo; content: SiteContent; ticket_types: TicketType[]; counters: Counter[];
  whatsapp: Record<string, boolean>; storage_configured: boolean;
}

export interface WalkinResult { booking_id: string; reference: string; payment_id: string; total_amount: number; confirmed: boolean; tickets: TicketRow[] }
