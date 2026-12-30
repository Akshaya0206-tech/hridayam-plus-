"""Creates the first Programme Officer on an empty production database."""
import getpass

from sqlalchemy import select

from app.database.session import SessionLocal
from app.database.setup import migrate
from app.models import User
from app.security.auth import hash_password
from app.security.roles import ADMIN
from seed.seed import ensure_roles


def main():
    migrate()
    with SessionLocal() as db:
        ensure_roles(db)
        if db.scalar(select(User.id).where(User.role_code == ADMIN)):
            raise SystemExit("A Programme Officer account already exists.")
        name, email, staff_id = input("Name: ").strip(), input("Email: ").strip().lower(), input("Staff ID: ").strip().upper()
        password = getpass.getpass("Password (10+ characters): ")
        if len(password) < 10 or "@" not in email:
            raise SystemExit("Enter a valid email and a password of at least 10 characters.")
        db.add(User(name=name, email=email, staff_id=staff_id, role_code=ADMIN, password_hash=hash_password(password)))
        db.commit()
    print("Account created.")


if __name__ == "__main__":
    main()
