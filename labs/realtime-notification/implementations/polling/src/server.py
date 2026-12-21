import os
from pathlib import Path

from aiohttp import web

from shared.app import advance, create_shared_app

STATIC = Path(__file__).with_name("static")
routes = web.RouteTableDef()
# Polls use the shared GET /api/orders/{order_id}. No notification code is needed here.
routes.post("/api/orders/{order_id}/advance")(advance)


@routes.get("/orders/{order_id}")
async def customer_page(request: web.Request) -> web.FileResponse:
    return web.FileResponse(STATIC / "customer.html")


@routes.get("/static/customer.js")
async def customer_script(request: web.Request) -> web.FileResponse:
    return web.FileResponse(STATIC / "customer.js")


def create_app(path: Path) -> web.Application:
    app = create_shared_app(path)
    app.add_routes(routes)
    return app


if __name__ == "__main__":
    web.run_app(
        create_app(Path(os.environ.get("DB_PATH", "/data/orders.sqlite3"))),
        host="0.0.0.0", port=8080, shutdown_timeout=2,
    )
