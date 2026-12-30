from alembic import command
from alembic.config import Config

from app.core.config import BACKEND_DIR, get_settings


def migrate(url: str | None = None) -> None:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.attributes["url"] = url or get_settings().database_url
    command.upgrade(config, "head")
