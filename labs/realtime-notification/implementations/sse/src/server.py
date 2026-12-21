import asyncio
import json
import os
from pathlib import Path

from aiohttp import web

from shared.app import STORE, advance, create_shared_app, find_order

STATIC = Path(__file__).with_name("static")
RETRY_MS = 1000
HEARTBEAT_SECONDS = 10
routes = web.RouteTableDef()


class ChangeSignal:
    def __init__(self) -> None:
        self.event = asyncio.Event()

    def notify(self) -> None:
        self.event.set()
        self.event = asyncio.Event()


CHANGES = web.AppKey("changes", ChangeSignal)


@routes.get("/orders/{order_id}")
async def customer_page(request: web.Request) -> web.FileResponse:
    return web.FileResponse(STATIC / "customer.html")


@routes.get("/static/customer.js")
async def customer_script(request: web.Request) -> web.FileResponse:
    return web.FileResponse(STATIC / "customer.js")


@routes.post("/api/orders/{order_id}/advance")
async def advance_order(request: web.Request) -> web.Response:
    response = await advance(request)
    request.app[CHANGES].notify()
    return response


@routes.get("/api/orders/{order_id}/events")
async def stream_order(request: web.Request) -> web.StreamResponse:
    order = find_order(request)
    raw_cursor = request.headers.get("Last-Event-ID", "0")
    if raw_cursor not in {str(version) for version in range(order.version + 1)}:
        raise web.HTTPBadRequest(text="Invalid Last-Event-ID for this order.")
    cursor = int(raw_cursor)
    stream = web.StreamResponse(headers={
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
    })
    try:
        await stream.prepare(request)
        await stream.write(f"retry: {RETRY_MS}\n\n".encode())
        clock = asyncio.get_running_loop().time
        heartbeat_at = clock() + HEARTBEAT_SECONDS
        while True:
            # Capture the signal before reading. A commit during a write wakes the next read.
            change = request.app[CHANGES].event
            for event_id, status in request.app[STORE].events_after(order.id, cursor):
                data = json.dumps({"status": status}, separators=(",", ":"))
                await stream.write(f"id: {event_id}\nevent: status\ndata: {data}\n\n".encode())
                cursor = event_id
                heartbeat_at = clock() + HEARTBEAT_SECONDS
            remaining = heartbeat_at - clock()
            if remaining > 0:
                try:
                    await asyncio.wait_for(change.wait(), timeout=remaining)
                    continue
                except TimeoutError:
                    pass
            await stream.write(b": heartbeat\n\n")
            heartbeat_at = clock() + HEARTBEAT_SECONDS
    except ConnectionError:
        return stream


def create_app(path: Path) -> web.Application:
    app = create_shared_app(path)
    app[CHANGES] = ChangeSignal()
    app.add_routes(routes)
    return app


if __name__ == "__main__":
    web.run_app(
        create_app(Path(os.environ.get("DB_PATH", "/data/orders.sqlite3"))),
        host="0.0.0.0", port=8080, handler_cancellation=True, shutdown_timeout=2,
    )
