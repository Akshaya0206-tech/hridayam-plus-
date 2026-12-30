from alembic import context

import app.models  # noqa: F401  (registers every table)
from app.core.config import get_settings
from app.database.base import Base
from app.database.session import build_engine

target_metadata = Base.metadata
url = context.config.attributes.get("url") or get_settings().database_url

if context.is_offline_mode():
    context.configure(url=url, target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    with build_engine(url).connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata, render_as_batch=connection.dialect.name == "sqlite")
        with context.begin_transaction():
            context.run_migrations()
