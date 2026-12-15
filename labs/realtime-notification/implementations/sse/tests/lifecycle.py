"""Probe an isolated Compose instance from within its app container."""

import json
import sys
from urllib.error import HTTPError
from urllib.request import Request, urlopen

BASE_URL = "http://127.0.0.1:8080"


def open_request(path: str, payload: dict[str, object] | None = None) -> object:
    data = json.dumps(payload).encode() if payload is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    with urlopen(Request(BASE_URL + path, data=data, headers=headers), timeout=4) as response:
        return json.load(response)


if sys.argv[1] == "create":
    order = open_request("/api/orders", {"customer": sys.argv[2], "drink": "Flat white"})
    assert isinstance(order, dict)
    path = f"/api/orders/{order['id']}"
    assert open_request(path + "/advance", {"version": 1}) == order | {
        "status": "Preparing", "version": 2,
    }
    try:
        open_request(path + "/advance", {"version": 1})
    except HTTPError as error:
        assert error.code == 409, error
    else:
        raise AssertionError("A stale staff operation advanced the order")
    print(order["id"])
elif sys.argv[1] == "present":
    path = f"/api/orders/{sys.argv[2]}"
    order = open_request(path)
    assert isinstance(order, dict) and order["status"] == "Preparing", order
    request = Request(BASE_URL + path + "/events", headers={"Last-Event-ID": "1"})
    with urlopen(request, timeout=4) as stream:
        lines = [stream.readline() for _ in range(6)]
        assert lines == [
            b"retry: 1000\n", b"\n", b"id: 2\n", b"event: status\n",
            b'data: {"status":"Preparing"}\n', b"\n",
        ], lines
elif sys.argv[1] == "absent":
    try:
        open_request(f"/api/orders/{sys.argv[2]}")
    except HTTPError as error:
        assert error.code == 404, error
    else:
        raise AssertionError("Order leaked between environments or survived teardown")
else:
    raise SystemExit(f"Unknown action: {sys.argv[1]}")
