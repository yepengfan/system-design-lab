from collections.abc import AsyncGenerator
from contextlib import aclosing

import pytest
from starlette.testclient import TestClient

from order_status import routes
from order_status.app import app

PAID = 'id: 1\nevent: order-status\ndata: {"status": "paid"}\n\n'
SHIPPED = 'id: 2\nevent: order-status\ndata: {"status": "shipped"}\n\n'
DELIVERED = 'id: 3\nevent: order-status\ndata: {"status": "delivered"}\n\n'
KEEPALIVE = ": keepalive\n\n"


@pytest.mark.parametrize(
    ("last_event_id", "expected"),
    [
        (None, [PAID, KEEPALIVE, SHIPPED, KEEPALIVE, DELIVERED, KEEPALIVE, KEEPALIVE]),
        ("", [PAID]),
        ("1", [SHIPPED, KEEPALIVE, DELIVERED]),
        ("2", [DELIVERED, KEEPALIVE]),
        ("3", [KEEPALIVE, KEEPALIVE]),
    ],
)
def test_events(
    last_event_id: str | None,
    expected: list[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def skip_delay(_seconds: float) -> None:
        pass

    # TestClient buffers streaming responses. Bound the real stream for the test.
    stream_order = routes.stream_order

    async def finite_stream(after_id: int) -> AsyncGenerator[str]:
        async with aclosing(stream_order(after_id)) as stream:
            for _ in expected:
                yield await anext(stream)

    monkeypatch.setattr(routes, "sleep", skip_delay)
    monkeypatch.setattr(routes, "stream_order", finite_stream)
    headers = {} if last_event_id is None else {"Last-Event-ID": last_event_id}
    response = TestClient(app).get("/events", headers=headers)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    assert response.headers["cache-control"] == "no-cache, no-transform"
    assert response.text == "".join(expected)


@pytest.mark.parametrize("last_event_id", ["0", "4", "01", "invalid"])
def test_unknown_last_event_id(last_event_id: str) -> None:
    response = TestClient(app).get("/events", headers={"Last-Event-ID": last_event_id})
    assert response.status_code == 400
    assert response.json() == {"error": "Unknown Last-Event-ID"}


def test_head() -> None:
    response = TestClient(app).head("/events")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    assert response.content == b""


def test_health() -> None:
    response = TestClient(app).get("/healthz")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_page() -> None:
    response = TestClient(app).get("/")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/html")
    assert 'new EventSource("/events")' in response.text
