"""Administrator setup (no public admin registration exists).

  python scripts/manage_admin.py add <email> [full name]        # allowlist an email (they sign in with their Supabase Auth password)
  python scripts/manage_admin.py create <email> <password>      # also create the Supabase Auth user (email pre-confirmed)
  python scripts/manage_admin.py disable <email>
"""

import asyncio
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from dotenv import load_dotenv  # noqa: E402

load_dotenv(Path(__file__).resolve().parent.parent / ".env")
from lib import pg, supa  # noqa: E402


async def main(cmd: str, email: str, extra: list[str]) -> None:
    await pg.open_pool()
    email = email.lower()
    async with pg.pool().acquire() as conn:
        if cmd in ("add", "create"):
            await conn.execute("insert into admins(email, full_name) values($1,$2) on conflict (email) do update set is_active=true",
                               email, " ".join(extra) if cmd == "add" and extra else None)
        if cmd == "create":
            user = await supa.admin_create_user(email, extra[0])
            await conn.execute("update admins set auth_user_id=$2 where email=$1", email, user["id"])
        if cmd == "disable":
            await conn.execute("update admins set is_active=false where email=$1", email)
    await pg.close_pool()
    print(f"{cmd} ok: {email}")


if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[1] not in ("add", "create", "disable") or (sys.argv[1] == "create" and len(sys.argv) < 4):
        print(__doc__); sys.exit(1)
    _ = os
    asyncio.run(main(sys.argv[1], sys.argv[2], sys.argv[3:]))
