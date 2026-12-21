# Polling interaction sequences

The participants use the names in the [C4 container view](container.md).

## A change appears on a later poll

```mermaid
sequenceDiagram
    accTitle: A change appears on a later poll
    participant Staff as Staff counter
    participant App as Pickup application
    participant DB as Orders
    participant Page as Customer tracking page
    Page->>App: GET order (poll 1)
    App->>DB: Read order
    App-->>Page: 200 Preparing
    Note over Page: Inspector shows Preparing · new.<br/>Wait two seconds.
    Page->>App: GET order (poll 2)
    App->>DB: Read order
    App-->>Page: 200 Preparing
    Note over Page: Inspector shows Preparing · unchanged.<br/>Wait two seconds.
    Staff->>App: POST advance with version
    App->>DB: Save Ready
    App-->>Staff: 200 Ready
    Note over App,Page: Nothing is sent to the customer yet
    Page->>App: GET order (poll 3)
    App->>DB: Read order
    App-->>Page: 200 Ready
    Note over Page: Show Ready.<br/>Inspector shows Ready · new.
```

The [pickup scenario](../../../features/pickup.feature) checks that Ready appears within five seconds and that the other customer stays on Preparing. The [Polling contract](../../../../../patterns/polling/contract.feature) checks the mechanism. Its [test steps](../tests/features/steps/contract.py) pause the page's clock, advance the order, and confirm that nothing reaches the page until it polls again.

## The server is unavailable

```mermaid
sequenceDiagram
    accTitle: Polling through an outage
    participant App as Pickup application
    participant Page as Customer tracking page
    Page->>App: GET order
    App-->>Page: 200 Received
    Note over App: Application stops
    Page-xApp: GET order
    Note over Page: Keep showing Received.<br/>Inspector shows failed.<br/>Wait two seconds.
    Note over App: Application starts with the saved orders
    Page->>App: GET order
    App-->>Page: 200 Received
    Note over Page: Polling continues
```

Recovery needs no cursor or replay, because each response carries the full current state. The cost is history: if an order moves from Received to Ready between two successful polls, the page never shows Preparing. See this by selecting **Start preparing** and **Mark ready** quickly one after the other. The SSE implementation [replays every transition](../../sse/architecture/sequences.md#interruption-and-resume) instead.
