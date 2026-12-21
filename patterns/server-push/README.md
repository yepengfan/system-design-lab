# Server Push

## Problem

Clients need prompt updates, but changes happen at unpredictable times. Frequent polling sends requests even when nothing has changed. Polling less often saves requests at the cost of later updates.

## Solution

The client subscribes and keeps a channel open so the server can send updates as they happen. Server-Sent Events (SSE) is one transport for this pattern. HTTP/2 Server Push is a separate protocol feature for sending resources a client is expected to request.

## How It Works

The client opens a channel and subscribes to the updates it needs. The server accepts the subscription and initiates each update on the same channel without a new request from the client.

```mermaid
sequenceDiagram
    accTitle: Server push subscription and updates
    participant Client
    participant Server
    Note over Client,Server: Server push subscription and updates
    Client->>Server: Open channel and subscribe
    Server-->>Client: Accept subscription
    Server-->>Client: Send first update
    Server-->>Client: Send next update
```

## Trade-offs

Push delivers prompt updates without repeated requests, but each open channel uses resources and clients must reconnect after interruptions. A disconnect can lose updates. Replaying them requires the server to retain updates and use a cursor to resume from the client's last received update.

Use [Polling](../polling/README.md) when the polling interval meets the freshness requirement. Long polling fits when updates are sparse and the client can keep a request pending until a change or timeout, then issue another.

## Examples

Verify the [Pattern Contract](contract.feature) with the [SSE coffee shop Lab](../../labs/realtime-notification/README.md). From the repository root, start the Lab with Docker Compose.

```sh
docker compose -f labs/realtime-notification/implementations/sse/compose.yaml -p pickup up --build --wait
```

If port 8080 is already in use, set `PICKUP_PORT` to a free port on the start command and open that port instead. With Colima the conflict may not be reported: the container shows healthy but the browser gets an empty response.

Open the [staff counter](http://127.0.0.1:8080/) and create two orders. Each card's **Open customer view** link opens a separate `/orders/<id>` page on the same port. To capture the full request history, open the browser's **Network** panel for each customer tab and reload it once before changing any orders.

| Step | Expected observation |
| --- | --- |
| Load the customer views with Network recording. | Each tab makes one initial order fetch and opens one `/api/orders/<id>/events` request with an EventStream. |
| Click **Start preparing** on both orders, then **Mark ready** on the first. | Both customer pages show **Preparing**. The first then shows **Ready** within five seconds without a refresh. The second stays **Preparing** for the full five seconds. |
| Inspect the first customer's EventStream. | The **Preparing** and **Ready** events arrive on the same open request. |
| Keep the customer tabs open for ten seconds and inspect the request lists. | No new order-status requests appear during the updates or the idle period. |

The Lab's [polling version](../../labs/realtime-notification/README.md#compare-polling-with-server-push) meets the same requirement without satisfying this contract. Measure notification latency from the successful staff action to the visible status change. [Coffee shop pickup scenario](../../labs/realtime-notification/features/pickup.feature#L2-L7)

Stop the Lab and remove its test data.

```sh
docker compose -f labs/realtime-notification/implementations/sse/compose.yaml -p pickup down --volumes --remove-orphans
```
