# Polling

## Problem

A client needs to notice changes on a server, but the changes happen at unpredictable times and the server has no way to reach the client. The client can tolerate learning about a change a little late.

## Solution

The client asks for the current state at a set interval and compares each answer with what it already has. The server only answers requests, so it does not track who is interested. [Server Push](../server-push/README.md) solves the same problem the other way round: the server sends each update on a channel the client keeps open.

## How It Works

The client requests the state, waits for the interval, and requests it again. A change that happens between two requests becomes visible in the next response. Most responses may carry nothing new.

```mermaid
sequenceDiagram
    accTitle: Polling for a change
    participant Client
    participant Server
    Note over Client,Server: Polling for a change
    Client->>Server: Request current state
    Server-->>Client: State A
    Note over Client: Wait for the interval
    Note over Server: State changes to B
    Client->>Server: Request current state
    Server-->>Client: State B
```

## Trade-offs

The interval sets both the delay and the cost. With an interval of T seconds, a change waits up to T plus one round trip, about T/2 on average. Each client sends about 3,600/T requests an hour, whether or not anything changed. Halving the interval halves the delay and doubles the requests. For example, 1,000 clients polling every 2 seconds send about 500 requests a second.

Polling is simple to run. Each request stands alone, any server instance can answer it, and a client recovers from an outage with its next request. It returns only the state at that moment, so a client can miss states that come and go between two requests.

Polling is enough when the interval meets the freshness requirement and the request volume is affordable. Choose [Server Push](../server-push/README.md) when updates must arrive sooner than an affordable interval allows, or when many clients would mostly receive unchanged answers. Long polling is an alternative in between: the server holds each request until a change or a timeout, then the client sends another.

## Examples

The [coffee shop pickup Lab](../../labs/realtime-notification/README.md) meets one business requirement with both patterns. Its [polling implementation](../../labs/realtime-notification/implementations/polling/README.md) asks for the order every two seconds and passes the same [pickup scenario](../../labs/realtime-notification/features/pickup.feature) as the Server Push version. The Lab checks this page's [Pattern Contract](contract.feature) in a real browser. Polling does not satisfy the [Server Push contract](../server-push/contract.feature), because the client requests every update.

Run both versions [side by side](../../labs/realtime-notification/README.md#compare-polling-with-server-push) to compare their notification delay and request count.
