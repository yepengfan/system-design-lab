# Design patterns

The [system context](context.md) sets two requirements for the open customer page. It needs timely order updates during normal operation and it needs to catch up after a temporary interruption. The Lab solves them in two ways. The SSE implementation combines server push with cursor-based replay. The polling implementation uses one pattern for both.

## Server push for event notifications

When a change happens at an unpredictable time, an interested client needs to learn about it within a short delivery window. An event producer commits a change. A delivery endpoint holds a subscription opened by the consumer and sends matching updates on that channel when they become available. The order identifier scopes the subscription and the notifications it receives.

The barista may spend minutes preparing a drink, and the customer needs the update within five seconds of it being marked ready. Push can deliver as soon as the change is available without scheduling a request on every idle tab. Each open tab still uses a socket, server resources and periodic heartbeat traffic. Network interruptions and intermediary buffering can delay or prevent delivery. A wakeup can also reach an idle stream for another order in this implementation. Its order-scoped history query yields no new event for that customer.

**Alternative: polling.** Switch when a fixed delay is acceptable, clients are short-lived, or a network path cannot reliably pass streams. The next section describes how the Lab applies it.

## Polling

The [Polling pattern](../../../patterns/polling/README.md) turns the interaction around. The customer page asks for its order at a set interval, and the application only answers. The application keeps no subscriptions and holds no sockets open for updates. An interruption needs no special recovery, because the next successful request returns the current state.

The interval must leave enough room for the request and response within the five-second target. The Lab uses two seconds, so a change normally appears within about two seconds, and every open page sends a request about every two seconds even when nothing changes. The page sees only the latest state, so it can miss Preparing if the order moves on between two polls. That satisfies the pickup scenario, which requires prompt notice of Ready.

**Alternative: server push.** Switch when notice must arrive faster than an affordable interval allows, when unchanged answers dominate the load, or, combined with replay, when every transition matters.

## Cursor-based replay

When the delivery channel drops, the consumer may be behind by several changes. The producer records ordered events in durable history along with the current state change. The consumer presents its last received position when it reconnects. The delivery endpoint reads the history for that subscription strictly after the cursor and continues with later changes on the same channel.

A customer can see Received before an interruption, then receive both Preparing and Ready after it. Storing state and history together keeps the recovery source consistent with accepted staff actions. The cursor orders events within a single order. It represents receipt by the browser's EventSource, with no application acknowledgement. Recovery needs a reconnecting client, a matching order and the saved history. This Lab stores every transition while its SQLite volume exists. A new page starts at the beginning of the order's history. Deleting the volume removes the recovery source. The implementation does not support retention gaps, cursor resets, or a delivery guarantee across independent instances.

**Alternative: refetch the current snapshot after reconnect.** Switch when the client only needs the latest state and intermediate transitions carry no value. A snapshot can also serve as a recovery boundary in a design that expires old history. The Lab's reconnect path uses its event history and has no snapshot fallback.

## Map the patterns to the Lab

The [SSE implementation](../implementations/sse/README.md) combines server push with cursor-based replay. The [polling implementation](../implementations/polling/README.md) needs only HTTP GET requests on a timer. In the SSE version, SSE is the HTTP streaming protocol. Native `EventSource` is the browser API that opens the stream, parses event IDs and retries with `Last-Event-ID`. Python's `sqlite3` library accesses the SQLite database that holds order state and history. aiohttp is the HTTP framework. An in-process signal prompts the handlers to read newly committed history.

A server push design can also deliver notifications over a WebSocket, and cursor-based replay can use a history endpoint with a cursor query parameter. Those are alternative technology mappings. The Lab implements SSE delivery with SQLite replay, and polling for the latest state.

| Pattern | Code and interaction | Gherkin and experiment | Evidence |
| --- | --- | --- | --- |
| Server push | [Stream handler](../implementations/sse/src/server.py) and [staff advance sequence](../implementations/sse/architecture/sequences.md#staff-advance-and-live-delivery) | [Only the customer whose drink is ready gets notified](../features/pickup.feature). Follow the two-order exercise in [Start the Lab](../README.md#start-the-lab) and measure streams in [Idle connection cost](../experiments/sse-reconnect.md#idle-connection-cost). | The first tracking page changes to Ready and logs `#3 · status` with a receive time and Ready payload. The other stays Preparing and shows no new status event from that action. The idle probe measures sockets' HTTP body traffic and server RSS outside the inspector. |
| Cursor-based replay | [Order history query](../shared/store.py) and [resume sequence](../implementations/sse/architecture/sequences.md#interruption-and-resume) | [The original EventSource replays every missed order event](../implementations/sse/tests/features/replay.feature). Use the [browser interruption or automated TCP gate](../experiments/sse-reconnect.md). | The inspector shows Reconnecting, then Live updates. It keeps `#1 · status` and adds `#2 · status` and `#3 · status` with the Preparing and Ready payloads. DevTools or the automated test confirms the request header `Last-Event-ID: 1`. |
| Polling | [Customer page](../implementations/polling/src/static/customer.js) and [later poll sequence](../implementations/polling/architecture/sequences.md#a-change-appears-on-a-later-poll) | [Only the customer whose drink is ready gets notified](../features/pickup.feature) and the [Polling contract](../../../patterns/polling/contract.feature). [Compare polling with Server Push](../README.md#compare-polling-with-server-push) shows the delay and request count. | Each poll logs an `OUT` request and an `IN` response with the same number. Most responses say `unchanged`. The first response after a staff action says `Ready · new`. |
