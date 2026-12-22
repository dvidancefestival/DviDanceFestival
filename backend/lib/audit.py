"""Audit trail + booking status history helpers (always called inside the caller's transaction)."""

import json


async def audit(conn, admin: dict | None, action: str, entity_type: str, entity_id=None,
                previous=None, new=None, metadata=None) -> None:
    await conn.execute(
        "insert into audit_logs(admin_id, admin_email, action, entity_type, entity_id, previous_value, new_value, metadata) "
        "values($1,$2,$3,$4,$5,$6,$7,$8)",
        admin["id"] if admin else None, admin["email"] if admin else None, action, entity_type,
        str(entity_id) if entity_id else None,
        json.loads(json.dumps(previous, default=str)) if previous is not None else None,
        json.loads(json.dumps(new, default=str)) if new is not None else None,
        json.loads(json.dumps(metadata, default=str)) if metadata is not None else None,
    )


async def set_booking_status(conn, booking_id, from_status, to_status, admin=None, reason=None) -> None:
    extra = ""
    if to_status == "CONFIRMED":
        extra = ", confirmed_at=now()"
    elif to_status == "CANCELLED":
        extra = ", cancelled_at=now()"
    await conn.execute(f"update bookings set status=$2, updated_at=now(){extra} where id=$1", booking_id, to_status)
    await conn.execute(
        "insert into booking_status_history(booking_id, from_status, to_status, changed_by, reason) values($1,$2,$3,$4,$5)",
        booking_id, from_status, to_status, admin["id"] if admin else None, reason)
