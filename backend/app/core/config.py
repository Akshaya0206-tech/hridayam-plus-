"""Application configuration, read from environment variables (or backend/.env)."""
from functools import lru_cache
from pathlib import Path

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
PROJECT_DIR = BACKEND_DIR.parent
DEV_SECRET = "development-only-secret-change-me-before-any-deployment"

DISCLAIMER = (
    "Demonstration prototype. All patient data and AI outputs are simulated. "
    "Not intended for clinical use."
)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env", env_prefix="HP_", extra="ignore", protected_namespaces=()
    )

    environment: str = "development"  # development | test | production
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'hridayam.db').as_posix()}"
    storage_dir: Path = BACKEND_DIR / "storage"
    demo_data_dir: Path = PROJECT_DIR / "demo-data"
    clinical_rules_file: Path = BACKEND_DIR / "app" / "core" / "clinical_rules.json"

    secret_key: str = DEV_SECRET
    access_token_minutes: int = 60
    bcrypt_rounds: int = 12
    login_max_failures: int = 8
    login_window_minutes: int = 15

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    max_upload_mb: int = 5
    # When set, FastAPI also serves the built frontend from this folder.
    frontend_dist: Path | None = None

    # "demo" = fixture adapter, "onnx" = partner model
    inference_adapter: str = "demo"
    onnx_model_path: Path | None = None
    onnx_config_path: Path | None = None

    demo_password: str = "Hridayam@123"

    @property
    def is_production(self) -> bool:
        return self.environment.lower() == "production"

    @property
    def demo_enabled(self) -> bool:
        return not self.is_production

    @model_validator(mode="after")
    def _production_guard(self):
        if self.is_production and (self.secret_key == DEV_SECRET or len(self.secret_key) < 32):
            raise ValueError("HP_SECRET_KEY must be set to a private value of 32+ characters in production")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
