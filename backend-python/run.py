import os
import uvicorn

from app.config import get_settings

if __name__ == "__main__":
    settings = get_settings()
    port_str = os.environ.get("PORT", "8000")
    try:
        port = int(port_str)
    except (ValueError, TypeError):
        port = 8000

    app_env = (os.environ.get("APP_ENV") or settings.app_env or "production").strip().lower()
    is_prod = app_env == "production"
    reload_env = os.environ.get("UVICORN_RELOAD", "").strip().lower()
    enable_reload = (not is_prod) if reload_env == "" else (reload_env in ("1", "true", "yes"))

    print(
        f"Starting QuickPress API on 0.0.0.0:{port} "
        f"(env={app_env}, reload={enable_reload}) with high-throughput engine..."
    )
    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=port,
        reload=enable_reload,
        timeout_keep_alive=65,
        backlog=2048,
        access_log=False,
    )
