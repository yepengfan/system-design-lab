# Interaction patterns

The recurring choice is when each participant has enough information to send something useful. Consider whether inputs arrive together or over time, whether an early partial output has value, and whether either party can produce messages without waiting for the other. An interaction pattern expresses those rules independently of the protocol.

| Pattern | Participants, interactions and fit | Trade-offs and failure boundary | Alternative and when to switch |
| --- | --- | --- | --- |
| Request-response | A requester sends one complete query to a responder. The responder returns one outcome. A barcode is enough to look up a product immediately. | The caller waits for one result or terminal failure. Separate requests have separate outcomes. | Use a batch request when scanners already buffer many barcodes and can tolerate waiting for the batch. |
| One-to-many | A requester sends one complete request. A producer releases several results as independent pieces of work finish. The shopper can start considering the earliest quote. | Partial results may precede cancellation, a deadline or another failure. A consumer must distinguish arrivals from completion. | Use one aggregate response if the shopper needs every result before making a decision. |
| Many-to-one aggregation | A producer sends inputs incrementally. An accumulator folds them into shared per-interaction state and emits one result when the producer declares input complete. The basket needs one final total. | There is no per-item output. Invalid inputs can terminate the interaction early. Losing the stream loses its unfinished accumulator unless the design adds state recovery. | Use a batch request if all inputs are available together. Use two-way streaming or independent requests when each input needs feedback. |
| Bidirectional streaming | Both endpoints can send while receiving. A shopper submits edits while a cart processor publishes resulting state and asynchronous pricing updates. | Two active streams and shared state complicate ordering, cancellation and recovery. An input can cause several outputs. The consumer needs a way to correlate actions and order revisions. | Use independent request-response calls when each change has exactly one immediate outcome. Add durable state and an explicit retry contract when an unfinished cart must survive disconnects. |

## Map the patterns to the Lab

The four patterns coexist in one solution. gRPC provides the RPC protocol and contracts for unary and streaming calls. HTTP/2 carries those native RPCs, protobuf defines and serializes the messages, and Python `grpc.aio` is the client and server library. The gateway uses the aiohttp web framework for HTTP and a separate WebSocket protocol for browser commands and observations. A pattern can use other transports, and a solution can combine patterns across different interactions. For example, a request-response API can carry a batch, while ordinary streamed responses can deliver one-to-many results.

| Pattern and gRPC implementation | Observable path | Experiment and inspector evidence |
| --- | --- | --- |
| Request-response via unary `GetProduct` | **A shopper looks up a known and an unknown barcode** | **Unary lookup** shows one Product and `OK`, or zero Product messages and `NOT_FOUND`. |
| One-to-many via server-streaming `GetDeliveryQuotes` | **A shopper receives each delivery option as it becomes available**, **A shopper can cancel the remaining delivery quotes**, and **A short deadline ends delivery quotes early** | **Staggered quotes** shows separate DeliveryQuote receives, time to first response, completion, and final status after cancellation or expiration. |
| Many-to-one aggregation via client-streaming `CalculateBasket` | **The basket calculator waits until the shopper has finished scanning** | **Basket half-close** shows multiple sends, a request half-close, and the sole BasketSummary. |
| Bidirectional streaming via `LiveCheckout` | **A live cart responds while the shopper keeps sending actions** | **Independent cart updates** shows sends and receives before half-close. Action IDs connect one input to multiple updates, and revisions show their order. |

A disconnect ends that tab's active call. The observable trace can survive a reconnect, but the Lab stores the active basket inside its RPC. A new call starts a new basket. Read the [native call timelines](../implementations/grpc/architecture/sequences.md), then run the [Gherkin scenarios](../features/checkout.feature) and [experiments](../experiments/rpc-timing.md).
