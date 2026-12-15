"""Run inside the app container to measure the cost of idle connections."""

import json
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from http.client import HTTPConnection
from pathlib import Path


def server_rss_kib() -> int:
    for line in Path("/proc/1/status").read_text().splitlines():
        if line.startswith("VmRSS:"):
            return int(line.split()[1])
    raise RuntimeError("Server RSS unavailable")


def read_heartbeat(connection: HTTPConnection) -> tuple[int, int]:
    response = connection.getresponse()
    assert response.status == 200, response.status
    initial_bytes = 0
    while line := response.readline():
        if line == b": heartbeat\n":
            return initial_bytes, len(line) + len(response.readline())
        initial_bytes += len(line)
    raise AssertionError("Disconnected before receiving a heartbeat")


with ExitStack() as stack:
    control = HTTPConnection("127.0.0.1", 8080, timeout=4)
    stack.callback(control.close)
    control.request(
        "POST", "/api/orders",
        json.dumps({"customer": "Idle stream probe", "drink": "Flat white"}),
        {"Content-Type": "application/json"},
    )
    response = control.getresponse()
    assert response.status == 201, response.status
    order = json.load(response)
    endpoint = f"/api/orders/{order['id']}/events"

baseline_started = time.monotonic()
time.sleep(10)
print(json.dumps({
    "subscribers": 0, "stream_requests": 0, "initial_body_bytes": 0, "first_heartbeat_bytes": 0,
    "server_rss_kib": server_rss_kib(),
    "seconds": round(time.monotonic() - baseline_started, 2),
}), flush=True)

for count in (8, 32):
    with ExitStack() as stack, ThreadPoolExecutor(max_workers=count) as pool:
        started = time.monotonic()
        connections = []
        for _ in range(count):
            connection = HTTPConnection("127.0.0.1", 8080, timeout=15)
            stack.callback(connection.close)
            connection.request("GET", endpoint)
            connections.append(connection)
        measurements = list(pool.map(read_heartbeat, connections))
        print(json.dumps({
            "subscribers": count, "stream_requests": count,
            "initial_body_bytes": sum(initial for initial, _ in measurements),
            "first_heartbeat_bytes": sum(heartbeat for _, heartbeat in measurements),
            "server_rss_kib": server_rss_kib(),
            "seconds": round(time.monotonic() - started, 2),
        }), flush=True)
