from asyncio import sleep
from collections.abc import AsyncGenerator
from pathlib import Path

from starlette.requests import Request
from starlette.responses import FileResponse, JSONResponse, Response, StreamingResponse
from starlette.routing import Route

from order_status.order import ORDER_EVENTS
from order_status.sse import KEEPALIVE, encode_event

KEEPALIVE_SECONDS = 2


async def stream_order(after_id: int) -> AsyncGenerator[str]:
    pending = (event for event in ORDER_EVENTS if event.id > after_id)
    for index, event in enumerate(pending):
        if index:
            await sleep(KEEPALIVE_SECONDS)
            yield KEEPALIVE
            await sleep(KEEPALIVE_SECONDS)
        yield encode_event(event)

    # Leave the stream open after delivery to demonstrate idle connections.
    while True:
        await sleep(KEEPALIVE_SECONDS)
        yield KEEPALIVE


async def events(request: Request) -> Response:
    last_event_id = request.headers.get("Last-Event-ID")
    after_id = 0
    if last_event_id:
        matching_event = next(
            (event for event in ORDER_EVENTS if str(event.id) == last_event_id), None
        )
        if matching_event is None:
            return JSONResponse({"error": "Unknown Last-Event-ID"}, status_code=400)
        after_id = matching_event.id

    return StreamingResponse(
        () if request.method == "HEAD" else stream_order(after_id),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform"},
    )


async def index(_request: Request) -> FileResponse:
    return FileResponse(Path(__file__).with_name("index.html"), media_type="text/html")


async def health(_request: Request) -> JSONResponse:
    return JSONResponse({"status": "ok"})


routes = [
    Route("/", index),
    Route("/events", events, methods=["GET"]),
    Route("/healthz", health),
]
