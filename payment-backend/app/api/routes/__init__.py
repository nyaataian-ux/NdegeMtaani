from app.api.routes.payments import router as payments_router
from app.api.routes.admin import router as admin_router

__all__ = ["payments_router", "admin_router"]