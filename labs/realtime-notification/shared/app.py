"""Staff pages and order API shared by pickup notification implementations."""

from dataclasses import asdict
from pathlib import Path

from aiohttp import web

from shared.orders import order_label
from shared.store import Order, StaleOrder, Store

STATIC = Path(__file__).with_name("static")
STORE = web.AppKey("store", Store)
routes = web.RouteTableDef()


@routes.get("/")
async def staff_page(request: web.Request) -> web.FileResponse:
    return web.FileResponse(STATIC / "staff.html")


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


async def advance(request: web.Request) -> web.Response:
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
    return web.json_response(asdict(updated))


def create_shared_app(path: Path) -> web.Application:
    app = web.Application(client_max_size=8192)
    app[STORE] = Store(path)

    async def close_store(application: web.Application) -> None:
        application[STORE].db.close()

    app.on_cleanup.append(close_store)
    app.add_routes(routes)
    app.router.add_static("/static", STATIC)
    return app
