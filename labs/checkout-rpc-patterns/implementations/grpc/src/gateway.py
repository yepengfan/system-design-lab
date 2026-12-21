import asyncio
import json
import os
import sqlite3
import time
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import checkout_pb2 as pb
import checkout_pb2_grpc as rpc
import grpc
from aiohttp import WSCloseCode, WSMsgType, web
from google.protobuf.json_format import MessageToDict
from google.protobuf.message import Message

from shared.basket import PRODUCTS

MODES = {
    "GetProduct": "Unary",
    "GetDeliveryQuotes": "Server streaming",
    "CalculateBasket": "Client streaming",
    "LiveCheckout": "Bidirectional streaming",
}
STATIC = Path(__file__).with_name("static")
SESSION_IN_USE = 4009
Event = dict[str, Any]


class TraceStore:
    def __init__(self, path: str) -> None:
        self.db = sqlite3.connect(path)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("CREATE TABLE IF NOT EXISTS events "
                        "(id INTEGER PRIMARY KEY, session TEXT, entry TEXT)")
        self.db.execute("CREATE INDEX IF NOT EXISTS by_session ON events(session, id)")

    def append(self, session: str, event: Event) -> None:
        with self.db:
            self.db.execute("INSERT INTO events(session, entry) VALUES (?, ?)",
                            (session, json.dumps(event)))

    def history(self, session: str) -> list[Event]:
        return [json.loads(entry) for (entry,) in self.db.execute(
            "SELECT entry FROM events WHERE session = ? ORDER BY id", (session,))]

    def clear(self, session: str) -> None:
        with self.db:
            self.db.execute("DELETE FROM events WHERE session = ?", (session,))


class Run:
    def __init__(self, bridge: "Bridge", method: str, deadline: int) -> None:
        self.bridge = bridge
        self.method = method
        self.deadline = deadline
        self.id = uuid4().hex[:12]
        self.started = time.monotonic()
        self.open = method in ("CalculateBasket", "LiveCheckout")
        self.cancel_requested = False
        self.first_response = True
        self.sequence = 0
        self.action_id = 0
        self.task: asyncio.Task[None]
        self.call: Any

    async def event(self, kind: str, **fields: Any) -> None:
        self.sequence += 1
        await self.bridge.emit({
            "kind": kind, "rpc": self.id, "method": self.method, "mode": MODES[self.method],
            "sequence": self.sequence, "at_ms": round((time.monotonic() - self.started) * 1000, 1),
            "time": time.time(), **fields,
        })

    async def message(self, direction: str, message: Message) -> None:
        first = self.first_response and direction == "receive"
        if first:
            self.first_response = False
        await self.event("protobuf", direction=direction, type=message.DESCRIPTOR.name,
                         first_response=first, bytes=len(message.SerializeToString()),
                         payload=MessageToDict(message, preserving_proto_field_name=True,
                                               always_print_fields_with_no_presence=True))

    async def start(self, request: Message | None) -> None:
        stub = self.bridge.stub
        method = getattr(stub, self.method)
        # These are real grpc.aio calls. Stream writes and reads use independent coroutines.
        self.call = (method(request, timeout=self.deadline) if request is not None
                     else method(timeout=self.deadline))
        await self.event("start", deadline_s=self.deadline)
        if request is not None:
            await self.message("send", request)
        self.task = asyncio.create_task(self.read())

    async def read(self) -> None:
        try:
            if self.method in ("GetDeliveryQuotes", "LiveCheckout"):
                async for response in self.call:
                    await self.message("receive", response)
            else:
                await self.message("receive", await self.call)
        except (grpc.aio.AioRpcError, asyncio.CancelledError):
            # grpc.aio raises on failed reads and local cancellation. Use the call's
            # terminal code below for both cases.
            pass
        code = await self.call.code()
        details = await self.call.details()
        self.open = False
        self.bridge.run = None
        await self.event("status", code=code.name, details=details or "")

    async def send(self, barcode: str, operation: str) -> None:
        if not self.open or self.cancel_requested:
            raise ValueError("The request stream is closed")
        if self.method == "CalculateBasket":
            if operation != "SCAN":
                raise ValueError("Basket calculation accepts scans")
            request: Message = pb.BasketItem(barcode=barcode, quantity=1)
        else:
            self.action_id += 1
            request = pb.CartAction(barcode=barcode, action_id=self.action_id,
                                    operation=pb.CartAction.Operation.Value(operation))
        await self.event("action", label=f"{operation.capitalize()} {barcode}")
        await self.message("send", request)
        try:
            await self.call.write(request)
        except (asyncio.InvalidStateError, grpc.RpcError):
            await self.event("note", label="gRPC write failed before it completed")

    async def finish(self) -> None:
        if not self.open or self.cancel_requested:
            raise ValueError("The request stream is closed")
        self.open = False
        await self.event("action", label="Finish requested")
        try:
            await self.call.done_writing()
        except (asyncio.InvalidStateError, grpc.RpcError):
            await self.event("note", label="gRPC half-close failed before it completed")
        else:
            await self.event("half_close", label="Gateway half-closed the request stream")

    async def cancel(self, label: str) -> None:
        if self.cancel_requested or self.call.done():
            return
        self.cancel_requested = True
        await self.event("action", label=label)
        self.call.cancel()


class Bridge:
    def __init__(self, socket: web.WebSocketResponse, stub: Any,
                 store: TraceStore, session: str) -> None:
        self.socket = socket
        self.stub = stub
        self.store = store
        self.session = session
        self.run: Run | None = None
        self.finished = asyncio.Event()
        self.probe_lock = asyncio.Lock()
        self.probe: tuple[bytes, asyncio.Event] | None = None

    async def reachable(self) -> bool:
        async with self.probe_lock:
            if self.socket.closed:
                return False
            nonce = uuid4().bytes
            pong = asyncio.Event()
            self.probe = (nonce, pong)
            try:
                await self.socket.ping(nonce)
                await asyncio.wait_for(pong.wait(), timeout=1)
                return not self.socket.closed
            except ConnectionError:
                return False
            finally:
                self.probe = None

    def receive_pong(self, payload: bytes) -> None:
        if self.probe is not None and payload == self.probe[0]:
            self.probe[1].set()

    async def push(self, data: Event) -> None:
        if not self.socket.closed:
            try:
                await self.socket.send_json(data)
            except ConnectionError:
                pass

    async def emit(self, event: Event) -> None:
        self.store.append(self.session, event)
        await self.push({"event": event})

    async def restore(self) -> None:
        history = self.store.history(self.session)
        active = {event["rpc"]: event for event in history if event["kind"] == "start"}
        for event in history:
            if event["kind"] in ("status", "interrupted"):
                active.pop(event["rpc"], None)
        for start in active.values():
            last = next(event for event in reversed(history) if event["rpc"] == start["rpc"])
            interrupted = {
                "kind": "interrupted", "rpc": start["rpc"], "method": start["method"],
                "mode": start["mode"], "sequence": last["sequence"] + 1, "time": time.time(),
                "label": "Gateway restarted before it recorded a final gRPC status",
            }
            self.store.append(self.session, interrupted)
            history.append(interrupted)
        await self.push({"history": history})

    async def command(self, data: Event) -> None:
        command = data.get("command")
        run = self.run
        if command == "reset":
            if run is not None:
                await run.cancel("Reset requested")
                await run.task
            self.store.clear(self.session)
            await self.push({"history": []})
        elif command == "start":
            if run is not None:
                raise ValueError("Finish or cancel the current call first")
            method = data.get("method")
            deadline = data.get("deadline")
            if method not in MODES or deadline not in (1, 5, 60):
                raise ValueError("Select a method and a deadline")
            request: Message | None = None
            if method == "GetProduct":
                request = pb.ProductRequest(barcode=str(data.get("barcode", ""))[:32])
            elif method == "GetDeliveryQuotes":
                request = pb.Cart(items=[pb.BasketItem(barcode="1001", quantity=2)])
            new_run = Run(self, method, deadline)
            self.run = new_run
            await new_run.event("action", label={
                "GetProduct": "Look up product",
                "GetDeliveryQuotes": "Request carrier quotes",
                "CalculateBasket": "Open basket scan stream",
                "LiveCheckout": "Open live cart",
            }[method])
            await new_run.start(request)
        elif run is None:
            raise ValueError("Start a call first")
        elif command == "send":
            await run.send(str(data.get("barcode", ""))[:32], str(data.get("operation")))
        elif command == "finish":
            await run.finish()
        elif command == "cancel":
            await run.cancel("Cancel requested by shopper")
        else:
            raise ValueError("Unknown bridge command")


CHANNEL = web.AppKey("channel", grpc.aio.Channel)
STORE = web.AppKey("trace store", TraceStore)
CONNECTED = web.AppKey("connected sessions", dict[str, Bridge])


async def services(app: web.Application) -> AsyncIterator[None]:
    app[STORE] = TraceStore(os.getenv("TRACE_DB", "/data/trace.sqlite"))
    app[CONNECTED] = {}
    async with grpc.aio.insecure_channel(os.getenv("GRPC_TARGET", "checkout:50051")) as channel:
        app[CHANNEL] = channel
        yield
    app[STORE].db.close()


async def websocket(request: web.Request) -> web.WebSocketResponse:
    if request.headers.get("Origin") != f"{request.scheme}://{request.host}":
        raise web.HTTPForbidden()
    try:
        session = UUID(request.query.get("session", "")).hex
    except ValueError:
        raise web.HTTPBadRequest(text="Missing browser session") from None
    connected = request.app[CONNECTED]
    socket = web.WebSocketResponse(heartbeat=15, timeout=1, autoping=False, max_msg_size=4096)
    await socket.prepare(request)
    while existing := connected.get(session):
        try:
            reachable = await existing.reachable()
        except TimeoutError:
            # A slow socket can still own the trace. Retry without evicting it.
            await socket.close(code=WSCloseCode.TRY_AGAIN_LATER, message=b"Retry trace session")
            return socket
        if reachable:
            # Browser WebSockets cannot read the HTTP status of a rejected upgrade.
            await socket.close(code=SESSION_IN_USE, message=b"Trace session already connected")
            return socket
        await existing.socket.close(code=WSCloseCode.GOING_AWAY, drain=False)
        # Wait for the old call's final event before the new tab reads the saved trace.
        await existing.finished.wait()
    bridge = Bridge(socket, rpc.CheckoutStub(request.app[CHANNEL]), request.app[STORE], session)
    connected[session] = bridge
    try:
        await bridge.restore()
        try:
            async for message in socket:
                if message.type == WSMsgType.PONG:
                    bridge.receive_pong(message.data)
                elif message.type == WSMsgType.PING:
                    await socket.pong(message.data)
                elif message.type == WSMsgType.TEXT:
                    try:
                        command = json.loads(message.data)
                        if not isinstance(command, dict):
                            raise ValueError("Send a command object")
                        await bridge.command(command)
                    except (ValueError, TypeError) as error:
                        await bridge.push({"error": str(error)})
        finally:
            if bridge.run is not None:
                run = bridge.run
                await run.cancel("Browser bridge disconnected")
                await run.task
    finally:
        del connected[session]
        bridge.finished.set()
    return socket


async def close_websockets(app: web.Application) -> None:
    for bridge in list(app[CONNECTED].values()):
        await bridge.socket.close(code=WSCloseCode.GOING_AWAY, message=b"Gateway stopping")


async def health(request: web.Request) -> web.Response:
    state = request.app[CHANNEL].get_state(try_to_connect=True)
    return web.Response(text=state.name, status=200 if state == grpc.ChannelConnectivity.READY
                        else 503)


async def index(_: web.Request) -> web.FileResponse:
    return web.FileResponse(STATIC / "index.html")


async def catalog(_: web.Request) -> web.Response:
    return web.json_response([{"barcode": p.barcode, "name": p.name, "cents": p.unit_cents}
                              for p in PRODUCTS.values()])


def main() -> None:
    app = web.Application()
    app.cleanup_ctx.append(services)
    app.on_shutdown.append(close_websockets)
    app.add_routes([web.get("/", index), web.get("/catalog", catalog),
                    web.get("/bridge", websocket), web.get("/health", health),
                    web.static("/assets", STATIC)])
    web.run_app(app, host="0.0.0.0", port=8080, shutdown_timeout=3)


if __name__ == "__main__":
    main()
