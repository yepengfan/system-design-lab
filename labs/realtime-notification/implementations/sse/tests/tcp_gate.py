"""Forward real browser TCP traffic and interrupt it on demand."""

import asyncio
from collections.abc import Coroutine
from threading import Thread
from typing import Any, TypeVar

T = TypeVar("T")


class TcpGate:
    def __init__(self, target: str, port: int):
        self.target = target
        self.port = port
        self.loop = asyncio.new_event_loop()
        self.thread = Thread(target=self.loop.run_forever, daemon=True)
        self.clients: dict[asyncio.StreamWriter, asyncio.Task[None]] = {}
        self.blocked = False
        self.retries: list[str] = []
        self.thread.start()
        self.server = self._call(asyncio.start_server(self._forward, "127.0.0.1", 0))
        self.url = f"http://127.0.0.1:{self.server.sockets[0].getsockname()[1]}"

    def _call(self, work: Coroutine[Any, Any, T]) -> T:
        return asyncio.run_coroutine_threadsafe(work, self.loop).result(timeout=5)

    async def _forward(self, client: asyncio.StreamReader, downstream: asyncio.StreamWriter) -> None:
        task = asyncio.current_task()
        assert task is not None
        self.clients[downstream] = task
        upstream = None
        try:
            if self.blocked:
                # Record actual retries on the socket and end them without an HTTP response.
                request = await asyncio.wait_for(client.readuntil(b"\r\n\r\n"), 3)
                self.retries.append(request.decode("iso-8859-1"))
                downstream.transport.abort()
                return
            server, upstream = await asyncio.open_connection(self.target, self.port)
            async with asyncio.TaskGroup() as pipes:
                pipes.create_task(self._pipe(client, upstream))
                pipes.create_task(self._pipe(server, downstream))
        except* (OSError, EOFError, TimeoutError):
            pass
        finally:
            if upstream is not None:
                upstream.close()
            downstream.close()
            del self.clients[downstream]

    @staticmethod
    async def _pipe(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        while data := await reader.read(65536):
            writer.write(data)
            await writer.drain()
        # An EOF ends both directions of this browser connection.
        raise EOFError

    def cut(self) -> int:
        async def block() -> int:
            self.blocked = True
            active = list(self.clients)
            for client in active:
                client.transport.abort()
                self.clients[client].cancel()
            return len(active)

        return self._call(block())

    def restore(self) -> list[str]:
        async def unblock() -> list[str]:
            self.blocked = False
            return self.retries.copy()

        return self._call(unblock())

    def blocked_requests(self) -> list[str]:
        async def snapshot() -> list[str]:
            return self.retries.copy()

        return self._call(snapshot())

    def close(self) -> None:
        async def shutdown() -> None:
            self.server.close()
            tasks = list(self.clients.values())
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await self.server.wait_closed()

        try:
            self._call(shutdown())
        finally:
            self.loop.call_soon_threadsafe(self.loop.stop)
            self.thread.join()
            self.loop.close()
