from fastapi import APIRouter, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.api import admin, auth, dashboards, referrals, screenings
from app.core.config import DISCLAIMER, get_settings
from app.core.errors import NotFound, install_error_handlers
from app.database.session import SessionLocal

settings = get_settings()

app = FastAPI(
    title="Hridayam Pulse API",
    version="1.0.0",
    description=f"**{DISCLAIMER}**\n\nAI flags. Doctor decides. Echo confirms. Treatment begins.",
    docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json",
)
install_error_handlers(app)
app.add_middleware(
    CORSMiddleware, allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_methods=["*"], allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "same-origin")
    if request.url.path.startswith("/api/v1"):
        response.headers.setdefault("Cache-Control", "no-store")
    return response


api = APIRouter(prefix="/api/v1")
for module in (auth, dashboards, screenings, referrals, admin):
    api.include_router(module.router)


@api.get("/health", tags=["System"])
def health():
    with SessionLocal() as db:
        db.execute(text("SELECT 1"))
    return {"status": "ok", "demo_enabled": settings.demo_enabled, "disclaimer": DISCLAIMER}


app.include_router(api)

if settings.frontend_dist and settings.frontend_dist.is_dir():
    dist = settings.frontend_dist.resolve()
    app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            raise NotFound("Not found.")
        target = (dist / path).resolve()
        if path and target.is_file() and target.is_relative_to(dist):
            return FileResponse(target)
        return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})
