import asyncio
import json
import os
from dataclasses import asdict
from pathlib import Path

from aiohttp import web

from shared.orders import order_label
from src.store import Order, StaleOrder, Store

STATIC = Path(__file__).with_name("static")
STORE = web.AppKey("store", Store)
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


@routes.get("/")
async def staff_page(request: web.Request) -> web.FileResponse:
    return web.FileResponse(STATIC / "staff.html")


@routes.get("/orders/{order_id}")
async def customer_page(request: web.Request) -> web.FileResponse:
    return web.FileResponse(STATIC / "customer.html")


@routes.get("/health")
async def health(request: web.Request) -> web.Response:
    return web.Response(text="ok")


def find_order(request: web.Request) -> Order:
    try:
        return request.app[STORE].get(request.match_info["order_id"])
    except KeyError as error:
        raise web.HTTPNotFound(text="Order not found.") from error


@routes.get("/api/orders/{order_id}")
async def get_order(request: web.Request) -> web.Response:
    return web.json_response(asdict(find_order(request)), headers={"Cache-Control": "no-store"})


@routes.get("/api/orders")
async def list_orders(request: web.Request) -> web.Response:
    orders = request.app[STORE].list_orders()
    return web.json_response([asdict(order) for order in orders], headers={"Cache-Control": "no-store"})


async def json_object(request: web.Request) -> dict[str, object]:
    if request.content_type != "application/json":
        raise web.HTTPUnsupportedMediaType(text="Send an application/json body.")
    try:
        body = await request.json()
    except ValueError as error:
        raise web.HTTPBadRequest(text="Invalid JSON.") from error
    if not isinstance(body, dict):
        raise web.HTTPBadRequest(text="Expected a JSON object.")
    return body


@routes.post("/api/orders")
async def create_order(request: web.Request) -> web.Response:
    body = await json_object(request)
    try:
        customer = order_label(body.get("customer"), "Customer name")
        drink = order_label(body.get("drink"), "Drink")
    except ValueError as error:
        raise web.HTTPBadRequest(text=str(error)) from error
    order = request.app[STORE].create(customer, drink)
    return web.json_response(asdict(order), status=201)


@routes.post("/api/orders/{order_id}/advance")
async def advance_order(request: web.Request) -> web.Response:
    order = find_order(request)
    version = (await json_object(request)).get("version")
    if type(version) is not int:
        raise web.HTTPBadRequest(text="Expected an integer order version.")
    try:
        updated = request.app[STORE].advance(order.id, version)
    except StaleOrder as error:
        raise web.HTTPConflict(text="This order changed. The board has been refreshed.") from error
    except ValueError as error:
        raise web.HTTPConflict(text=str(error)) from error
    request.app[CHANGES].notify()
    return web.json_response(asdict(updated))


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
    app = web.Application(client_max_size=8192)
    app[STORE] = Store(path)
    app[CHANGES] = ChangeSignal()

    async def close_store(application: web.Application) -> None:
        application[STORE].db.close()

    app.on_cleanup.append(close_store)
    app.add_routes(routes)
    app.router.add_static("/static", STATIC)
    return app


if __name__ == "__main__":
    web.run_app(
        create_app(Path(os.environ.get("DB_PATH", "/data/orders.sqlite3"))),
        host="0.0.0.0", port=8080, handler_cancellation=True, shutdown_timeout=2,
    )
