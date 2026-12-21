# Polling implementation

Read the [Polling pattern](../../../../patterns/polling/README.md) first, then use the [container view](architecture/container.md) and [interaction sequences](architecture/sequences.md) alongside the code. From the repository root, run the implementation with `./lab start polling` and check it with `./lab verify polling`. The [Lab README](../../README.md#start-the-lab) lists the other commands.

1. The staff flow is the same as in the SSE implementation. The [staff page](../../shared/static/staff.js), [order API](../../shared/app.py), [business rules](../../shared/orders.py) and [SQLite store](../../shared/store.py) all come from the Lab's `shared/` directory.
2. The [customer page](src/static/customer.js) requests `GET /api/orders/{order_id}`, shows the status if it changed, waits two seconds after the response, and asks again. Requests from one page never overlap. A failed poll keeps the last status on screen and the next poll tries again.
3. The [server](src/server.py) has no notification code. It answers each request with the order's current state and keeps no record of who is watching. The shared store also saves the event history that the SSE implementation replays. Polling never reads it.

Two seconds leaves room for a slow response within the five-second business limit. To try another interval, change `POLL_INTERVAL_MS` and start the Lab again. The contract check expects two seconds.

Browsers slow down timers in hidden tabs, which delays polls. Chromium can reduce them to one a minute after a page has been hidden for five minutes. Keep the customer page visible while measuring.
