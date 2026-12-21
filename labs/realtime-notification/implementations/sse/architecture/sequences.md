# SSE interaction sequences

The participants use the names in the [C4 container view](container.md). The stream and its wakeup signal both run inside the Pickup application. The Inspector is part of the Customer tracking page and records browser observations from the native EventSource callbacks.

## Stream establishment

```mermaid
---
config:
  sequence:
    wrap: true
    mirrorActors: false
---
sequenceDiagram
    actor Customer
    participant Page as Customer tracking page
    participant App as Pickup application
    participant DB as Orders and event history
    Customer->>App: Open tracking link<br/>GET /orders/{order_id}
    App-->>Page: Return HTML and load script
    Page->>App: GET /api/orders/{order_id}
    App->>DB: Look up order by ID
    alt Order exists
        DB-->>App: Current order
        App-->>Page: 200 JSON with order details
        Note over Page: Show details.<br/>Log Connecting.
        Page->>App: EventSource GET<br/>/api/orders/{order_id}/events
        App->>DB: Find order and its version
        Note over App: No Last-Event-ID.<br/>Start at cursor 0.
        App-->>Page: 200 text/event-stream<br/>retry: 1000
        Note over Page: Open callback logs Live updates
        App->>DB: Read this order's events<br/>with ID greater than 0
        DB-->>App: History from event 1
        App-->>Page: Event 1: status, Received
        Note over Page: Show Received.<br/>Log ID, type,<br/>payload and time.
    else Order is missing
        DB-->>App: No matching order
        App-->>Page: 404 Order not found
        Note over Page: Show load error.
    end
```

The details request fills in the order number, drink and customer name. Status updates come from the stream. Opening a fresh page after later transitions replays those rows after event 1. Step 1 of [Try it in the browser](../../../experiments/sse-reconnect.md#try-it-in-the-browser) uses a fresh order, so the inspector starts with Live updates and `#1 · status` with a Received payload. The first step of [Server-Sent Events recovery](../tests/features/replay.feature) verifies that initial event and status in Chromium.

## Staff advance and live delivery

```mermaid
---
config:
  sequence:
    wrap: true
    mirrorActors: false
---
sequenceDiagram
    actor Barista
    participant Staff as Staff counter
    participant App as Pickup application
    participant DB as Orders and event history
    participant Page as Customer tracking page
    Barista->>Staff: Create order
    Staff->>App: POST /api/orders<br/>with customer and drink
    App->>DB: Commit Received at<br/>version 1 with event 1
    App-->>Staff: 201 JSON with order
    Note over Barista,Page: Customer opens the tracking link and receives event 1
    loop Start preparing, then Mark ready
        Barista->>Staff: Advance order
        Staff->>App: POST advance<br/>with displayed version
        App->>DB: Check version and<br/>apply the next status
        alt Advance succeeds
            DB-->>App: State and event saved
            Note over App: Wake streams<br/>after commit.
            App-->>Staff: 200 updated order
            App->>DB: Read order history<br/>after stream cursor
            DB-->>App: Event 2 Preparing<br/>or event 3 Ready
            App-->>Page: Send status event on matching stream
            Note over Page: Show new status.<br/>Log event.
        else Version is stale
            DB-->>App: Reject stale version
            App-->>Staff: 409 Conflict
            Staff->>App: GET /api/orders
            App->>DB: Read current orders
            App-->>Staff: 200 current orders
            Note over Staff: Refresh board.<br/>Show error.
        end
    end
```

The staff page sends `POST /api/orders/{order_id}/advance` with the card's version. The app wakes handlers after the commit. The staff response and the browser's receipt of the event have no guaranteed order. Each handler captures the wakeup signal before reading history and moves its server-side cursor after writing a row. A later read can include a change that committed while the preceding event was being sent. If there is no new event, the stream sends an idle comment after about ten seconds. The inspector logs status callbacks and connection changes. The [wire check](../../../experiments/sse-reconnect.md#try-it-in-the-browser) shows heartbeat comments.

In [Pickup notifications](../../../features/pickup.feature), the customer for order 101 sees Ready within five seconds of the staff action, while order 102 stays Preparing throughout the window. The two-order exercise in [Start the Lab](../../../README.md#start-the-lab) lets learners compare the status and inspector logs on both pages. The [lifecycle probe](../../../acceptance/lifecycle.py) independently checks the stale-version 409. That staff error produces no customer event.

## Interruption and resume

```mermaid
---
config:
  sequence:
    wrap: true
    mirrorActors: false
---
sequenceDiagram
    participant Staff as Staff counter
    participant Page as Customer tracking page
    participant App as Pickup application
    participant DB as Orders and event history
    App-->>Page: Event 1: status, Received
    Note over Page: EventSource keeps ID 1
    App--xPage: Customer connection drops
    Note over Page: Reconnecting.<br/>Still Received.
    Staff->>App: Advance version 1,<br/>then version 2
    App->>DB: Commit Preparing at 2,<br/>then Ready at 3
    DB-->>App: State and events saved
    App-->>Staff: Updated order each time
    Page->>App: Same EventSource reconnects<br/>Last-Event-ID: 1
    App->>DB: Read order version<br/>to validate cursor
    alt Order exists and cursor is valid
        App-->>Page: 200 text/event-stream<br/>retry: 1000
        Note over Page: Open callback logs Live updates
        App->>DB: Read this order's events<br/>with ID greater than 1
        DB-->>App: Event 2 Preparing,<br/>then event 3 Ready
        App-->>Page: Replay event 2, then event 3
        Note over Page: Log both events.<br/>Show Ready.<br/>Retain ID 3.
    else Order missing or cursor rejected
        App-->>Page: 404 missing order<br/>or 400 invalid cursor
        Note over Page: EventSource closes.<br/>Updates unavailable.
    end
```

The cursor is scoped to the URL's order ID. The handler accepts exact decimal strings from 0 through the current order version. Missing headers default to 0. The replay query uses `id > cursor`: a reconnect from event 1 does not resend event 1 and a cursor already at the latest ID waits for future events. The one-second retry hint applies to EventSource reconnection. It does not guarantee restoration within one second. A successful reconnect after an app restart requires the original order and history on the same SQLite volume. If that history disappears with the order, the stream endpoint returns 404. The page does not create another EventSource after a terminal error.

In [Server-Sent Events recovery](../tests/features/replay.feature), the TCP gate cuts the customer connection and blocks retries before they reach the app. Staff requests still commit. The test verifies the original EventSource reconnects with `Last-Event-ID: 1` and receives exactly events 1, 2 and 3 across both connections. Steps 2 through 4 of [Try it in the browser](../../../experiments/sse-reconnect.md#try-it-in-the-browser) show Reconnecting followed by Live updates, ordered replay entries and browser receive timestamps. Inspect the request header in DevTools or use the wire command to exercise a cursor directly. The Gherkin scenario covers successful recovery after a transport interruption. The rejection branch documents the handler and browser error callback.
