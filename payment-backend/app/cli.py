import argparse
import asyncio
import getpass
from sqlalchemy import select

from app.core.security import hash_password
from app.db.models import AdminRole, AdminUser
from app.db.seed import seed_chart_of_accounts, seed_system_settings
from app.db.session import async_session_maker, init_db


async def cmd_seed() -> None:
    await init_db()
    async with async_session_maker() as db:
        await seed_chart_of_accounts(db)
        await seed_system_settings(db)
        await db.commit()
    print("Seeded Chart of Accounts and default system settings.")


async def cmd_create_admin(username: str, email: str, full_name: str, role: str, password: str | None) -> None:
    await init_db()
    pwd = password or getpass.getpass("Admin password (min 8 chars): ")
    role_enum = AdminRole(role)
    async with async_session_maker() as db:
        await seed_chart_of_accounts(db)
        await seed_system_settings(db)
        existing = (
            await db.execute(select(AdminUser).where(AdminUser.username == username))
        ).scalar_one_or_none()
        if existing:
            print(f"Admin user '{username}' already exists.")
            return
        user = AdminUser(
            username=username,
            email=email,
            full_name=full_name,
            hashed_password=hash_password(pwd),
            role=role_enum,
            is_active=True,
        )
        db.add(user)
        await db.commit()
    print(f"Created admin '{username}' with role {role_enum.value}.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Payment Backend CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("seed", help="Seed Chart of Accounts and system settings")

    admin_p = sub.add_parser("create-admin", help="Bootstrap an admin operator securely")
    admin_p.add_argument("--username", required=True)
    admin_p.add_argument("--email", required=True)
    admin_p.add_argument("--full-name", required=True)
    admin_p.add_argument("--role", default=AdminRole.SUPER_ADMIN.value, choices=[r.value for r in AdminRole])
    admin_p.add_argument("--password", default=None)

    args = parser.parse_args()
    if args.command == "seed":
        asyncio.run(cmd_seed())
    elif args.command == "create-admin":
        asyncio.run(cmd_create_admin(args.username, args.email, args.full_name, args.role, args.password))


if __name__ == "__main__":
    main()
