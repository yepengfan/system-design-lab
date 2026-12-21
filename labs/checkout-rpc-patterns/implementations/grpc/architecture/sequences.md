# Checkout sequences

The participants match the [container view](container.md). Browser messages on these diagrams are JSON on the WebSocket bridge. The gateway is the native gRPC client. It stores observed events in SQLite and publishes them to the inspector. The native call starts with a configured deadline. Solid arrows show messages or actions. Dashed arrows show responses, terminal observations, or bridge events. The examples show one ordering for illustration where work is independent.

## Product lookup

```mermaid
sequenceDiagram
    accTitle: Product lookup
    actor S as Shopper
    participant B as Checkout console<br/>and inspector
    participant G as Gateway
    participant C as Checkout service
    S->>B: Look up barcode
    B->>G: WebSocket start
    G->>C: GetProduct(ProductRequest)
    alt Known barcode
        C-->>G: Product, then OK
        G-->>B: Product event and final status
    else Unknown barcode
        C-->>G: NOT_FOUND with status detail
        G-->>B: Final status with detail
    end
```

Run **A shopper looks up a known and an unknown barcode** and the **Unary lookup** experiment. Select Product to see the decoded response and its serialized payload size. The unknown barcode produces a status row without a Product row.

## Delivery quotes

```mermaid
sequenceDiagram
    accTitle: Delivery quotes
    actor S as Shopper
    participant B as Checkout console<br/>and inspector
    participant G as Gateway
    participant C as Checkout service
    S->>B: Request quotes
    B->>G: WebSocket start and deadline selection
    G->>C: GetDeliveryQuotes(Cart with two oat milks)
    Note right of C: Run three carriers concurrently
    C-->>G: DeliveryQuote for Swift
    G-->>B: First quote event
    alt All quotes arrive before deadline
        C-->>G: DeliveryQuote for Parcel Post
        G-->>B: Second quote event
        C-->>G: DeliveryQuote for Green Route, then OK
        G-->>B: Last quote event and final status
    else Shopper cancels after first quote
        S->>B: Cancel call
        B->>G: WebSocket cancel
        G->>C: Cancel native call
        G-->>B: Client observes CANCELLED
    else One-second native deadline expires
        Note over G,C: gRPC terminates the call at its deadline
        G-->>B: Client observes DEADLINE_EXCEEDED
    end
```

Run the three **delivery quote** Gherkin scenarios and the **Staggered quotes** experiment. Compare **First response** and **Final status time**. Cancellation or timeout can leave a partial trace. The server cancels outstanding carrier tasks when the stream ends.

## Basket calculator

```mermaid
sequenceDiagram
    accTitle: Basket calculator
    actor S as Shopper
    participant B as Checkout console<br/>and inspector
    participant G as Gateway
    participant C as Checkout service
    S->>B: Start basket
    B->>G: WebSocket start
    G->>C: Open CalculateBasket
    loop Each valid scan before finish
        S->>B: Scan barcode
        B->>G: WebSocket scan
        G->>C: BasketItem
        Note right of C: Accumulate in RPC basket
    end
    alt Shopper finishes
        S->>B: Finish sending
        B->>G: WebSocket finish
        G->>C: Half-close request stream
        C-->>G: BasketSummary, then OK
        G-->>B: Summary event and final status
    else A scan contains an unknown barcode
        B->>G: WebSocket scan
        G->>C: BasketItem with unknown barcode
        C-->>G: NOT_FOUND
        G-->>B: Final status without a summary
    end
```

Run **The basket calculator waits until the shopper has finished scanning** and **Basket half-close**. The Summary appears only after the request half-close, and the response side can still deliver it. A bad scan can terminate the RPC earlier. Click **Cancel call** or let the deadline expire to end an unfinished basket.

## Live cart

```mermaid
sequenceDiagram
    accTitle: Live cart
    actor S as Shopper
    participant B as Checkout console<br/>and inspector
    participant G as Gateway
    participant C as Checkout service
    S->>B: Open live cart and scan oat milk
    B->>G: WebSocket start
    G->>C: Open LiveCheckout
    B->>G: WebSocket scan
    G->>C: CartAction SCAN, action 1
    C-->>G: CartUpdate for action 1
    G-->>B: Initial running total
    par Request side can continue
        S->>B: Scan or remove another item
        B->>G: WebSocket action
        G->>C: Another CartAction
        C-->>G: CartUpdate for that action
        G-->>B: Running total event
    and Response side can update independently
        opt Promotion becomes ready before finish
            C-->>G: Another CartUpdate for action 1
            G-->>B: Promotion update event
        end
    end
    alt Shopper finishes
        S->>B: Finish sending
        B->>G: WebSocket finish
        G->>C: Half-close request stream
        Note right of C: Wait for pending promotion
        C-->>G: Pending updates, then OK
        G-->>B: Remaining events and final status
    else Invalid removal
        B->>G: WebSocket removal
        G->>C: CartAction REMOVE for absent product
        C-->>G: INVALID_ARGUMENT
        G-->>B: Final status with error detail
    end
```

Run **A live cart responds while the shopper keeps sending actions** and **Independent cart updates**. Read `action_id` and `revision` on the CartUpdate rows. The server serializes mutations and writes. In a separate run, finish immediately after an oat milk scan to observe a scheduled update after half-close. Cancel or deadline can halt both directions and leave a partial trace.

## Bridge recovery and trace isolation

```mermaid
sequenceDiagram
    accTitle: Bridge recovery and trace isolation
    participant B as Checkout console<br/>and inspector
    participant G as Gateway
    participant C as Checkout service
    participant T as Trace store
    B->>G: Reconnect with saved session ID
    opt Session has an existing bridge
        G->>B: WebSocket ping on previous connection
        alt Previous connection responds
            B-->>G: WebSocket pong on previous connection
            G-->>B: Close new bridge with code 4009
            B->>G: Connect with fresh session ID
        else Probe times out
            G-->>B: Close new bridge with retryable code 1013
            B->>G: Retry using the same session ID
        else Previous connection is closed or failed
            G->>C: Cancel previous active RPC if present
            G->>T: Record prior final status if observed
        end
    end
    G->>T: Read events for accepted session
    G-->>B: WebSocket history
```

The browser role represents both connection attempts in this diagram. A missed pong alone leaves the previous session owner connected. An ordinary browser disconnect cancels its active call. A reconnect restores saved events. Live cart state ends with the call. If a gateway restart prevented capture of the final status, the restored trace marks that call interrupted and leaves the final status time unavailable. Run **A second checkout tab has its own trace** and the [slow-peer, stale-connection and active-reload checks](../../../acceptance/reconnect.py).

The [native tests](../tests/test_native.py) independently assert response ordering, time gaps, half-close, live actions, cancellation and deadlines. The [experiment](../../../experiments/rpc-timing.md) defines reproducible inputs and the [Gherkin feature](../../../features/checkout.feature) names each shopper path.
