# SSE implementation

Read the [design patterns](../../architecture/patterns.md) first, then use the [container view](architecture/container.md), [interaction sequences](architecture/sequences.md) and [local deployment view](architecture/deployment.md) alongside the code. From the repository root, run the implementation with `./lab start sse` and check it with `./lab verify sse`. The [Lab README](../../README.md#start-the-lab) lists the other commands.

1. The [staff page](src/static/staff.js) sends a JSON request to create an order or advance a specific order version. The [shared rules](../../shared/orders.py) define the sequence `Received → Preparing → Ready`. Each step is a staff action.
2. The [SQLite store](src/store.py) writes the current state and the corresponding history row in one transaction. Each order has its own event IDs, starting at 1. An advance for a stale order version returns HTTP 409.
3. The [SSE handler](src/server.py) streams status events for the order identified by the URL. After each advance commits, an in-process signal wakes the stream handlers. Each handler reads its own order's rows in ID order. The history query handles both replay and live delivery, including commits made while an earlier event is being sent.
4. The [customer page](src/static/customer.js) uses one native EventSource. A new page starts at the beginning of the order's history. On reconnect, the browser sends the most recent event ID it received. The handler reads rows strictly after that ID from SQLite. Idle streams send a comment every ten seconds, and the retry hint is one second. The inspector reads the same browser callbacks and payloads as the pickup status.

The Compose project has one aiohttp process and one SQLite volume. The notification signal lives in that process. SQLite owns recovery after a process restart. `./lab pause sse` closes the connection and keeps the database. `./lab resume sse` lets an existing browser resume with its cursor. `./lab stop sse` deletes the history.

This is a local teaching deployment. Staff access is open and customer links include a generated order identifier. A production deployment would need authorization, history retention, connection and load limits, operational monitoring, and a delivery design for multiple processes. Reverse proxies need to pass SSE through without buffering and allow the heartbeat interval.
