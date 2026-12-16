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

Use periodic polling when the polling interval meets the freshness requirement. Long polling fits when updates are sparse and the client can keep a request pending until a change or timeout, then issue another.

## Examples

In the coffee shop, customers subscribe to their own order status. Open two orders that are both `Preparing` and have staff mark one `Ready`. Within five seconds, the customer for that order should see `Ready` without refreshing. The other customer should see `Preparing` throughout that window.

Measure notification latency from the successful staff action to the visible status change. [Coffee shop pickup scenario (open Lab PR)](https://github.com/yepengfan/system-design-lab/blob/b17179a82ae8689b43b4417b5e4c4b34a6a5b964/labs/realtime-notification/features/pickup.feature#L2-L7)
