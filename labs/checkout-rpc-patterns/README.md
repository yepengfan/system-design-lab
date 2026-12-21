# Which RPC pattern fits each checkout interaction?

A self-checkout needs one product per barcode, delivery options as each carrier responds, one basket total after scanning, and live cart totals even while the shopper keeps scanning. This Lab asks where each of the four gRPC call shapes fits. The deciding constraint is when each side has enough information to send a useful message.

## Start

From the repository root, with Docker and Docker Compose available:

```sh
./lab start grpc
```

The checkout opens in your browser, normally at [http://127.0.0.1:8767/](http://127.0.0.1:8767/). If port 8767 is busy, `./lab` picks a free port and says so.

## Acceptance steps

Keep the 60-second deadline. Each row in the **Inspector** shows its time since the call started, its direction, and its message type. Select a row to see its payload and wall-clock time.

| RPC type | Action | Expected observation |
| --- | --- | --- |
| Unary | Under **Product lookup**, look up barcode `1001`. | One **Send** ProductRequest gets one **Receive** Product, then `OK`. |
| Server Streaming | Under **Delivery quotes**, select **Request quotes**. | One **Send** Cart gets three **Receive** DeliveryQuote rows, about one second apart. |
| Client Streaming | Under **Basket calculator**, select **Start basket**. Send scans for `1001` and `1002`, wait, then select **Finish sending**. | Two **Send** BasketItem rows get no reply while you wait. One **Receive** BasketSummary, with a total of 1130 cents, arrives only after **Finish sending**. |
| Bidirectional Streaming | Under **Live cart**, select **Start live cart**. Send one scan for `1001` and wait a second. Then select **Finish sending**. | Before you finish, one **Send** CartAction gets two **Receive** CartUpdate rows. Both have `action_id` 1. The server sent the second one, a promotion, without another request. |

Then leave the tab open and run `./lab pause grpc` and `./lab resume grpc`. The page shows **Browser bridge reconnecting**, then **Browser bridge connected**, with the same rows in the Inspector.

## Pause, resume, and stop

| Command | Result |
| --- | --- |
| `./lab pause grpc` | Stop the Lab and keep the recorded calls. A call that is still open ends, and its basket is lost. |
| `./lab resume grpc` | Continue with the same recorded calls and print the URL. |
| `./lab stop grpc` | Remove the containers, networks, and recorded calls. |

Resume keeps the previous port when it is free. If the port changes, the open tab cannot follow it, and the new page that opens starts with an empty Inspector because each tab's calls belong to the address it was opened on. Resume on the previous port to see them again.

## Learning path

1. [Business scope and actors](architecture/context.md)
2. [Interaction patterns and trade-offs](architecture/patterns.md)
3. [Native gRPC implementation](implementations/grpc/README.md), [container and deployment views](implementations/grpc/architecture/container.md), and [message sequences](implementations/grpc/architecture/sequences.md)
4. [Experiments and Inspector evidence](experiments/rpc-timing.md), including errors, cancellation, and deadlines, and [runnable shopper scenarios](features/checkout.feature)

The browser loads the page and catalog over HTTP. Its WebSocket sends control commands and receives Inspector observations. A Python `grpc.aio` client in the gateway makes native gRPC calls over HTTP/2 to a Python `grpc.aio` server in another container. Only the gateway has a host port.

## Experiment limits

Quotes use deterministic local delays so the experiment can establish message ordering and relative timing. Carrier performance, multiplexing under load, and reconnect recovery for an unfinished basket need separate experiments. The checkout has in-memory call state and local observability. Deployments handling money would need durable application state and a recovery contract.

## Verification

From the repository root, `./lab verify grpc` builds isolated app and browser-test containers, runs Ruff and mypy, exercises native RPCs directly, runs all Gherkin scenarios through Chromium, captures both viewport sizes, and checks lifecycle isolation with a second instance. Each run exports a new folder under `.reports/` in this Lab and removes its own containers, networks, and volumes. Reports include JUnit XML, screenshots, lifecycle output and service logs. The Validate workflow runs the same command in the Lab matrix and publishes the reports as an artifact.
