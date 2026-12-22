"""Delete all TEST data (bookings whose customer name starts with TEST_, and TEST ticket categories).
  python scripts/purge_test_data.py"""

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from dotenv import load_dotenv  # noqa: E402

load_dotenv(Path(__file__).resolve().parent.parent / ".env")
from lib import pg  # noqa: E402


async def main():
    await pg.open_pool()
    async with pg.pool().acquire() as conn:
        async with conn.transaction():
            ids = [r["id"] for r in await conn.fetch("select id from bookings where customer_name like 'TEST\\_%'")]
            await conn.execute("delete from bookings where id = any($1::uuid[])", ids)
            await conn.execute("delete from ticket_types where name like 'TEST %' and not exists (select 1 from booking_items bi where bi.ticket_type_id=ticket_types.id)")
            await conn.execute("delete from idempotency_keys")
    await pg.close_pool()
    print(f"purged {len(ids)} test bookings")


asyncio.run(main())
