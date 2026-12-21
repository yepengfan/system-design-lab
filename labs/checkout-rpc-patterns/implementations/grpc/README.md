# Native gRPC implementation

From the repository root, run this implementation with `./lab start grpc` and check it with `./lab verify grpc`. The [Lab README](../../README.md) gives the acceptance steps and lifecycle commands.

Read the [interaction patterns](../../architecture/patterns.md), then follow the [container and deployment views](architecture/container.md) and [message sequences](architecture/sequences.md).

- [Protocol](proto/checkout.proto) defines the four RPC signatures and message types. Docker generates the Python message classes, client stub and server base during the build.
- [Gateway](src/gateway.py) loads the HTML and catalog and accepts commands on `/bridge`. It opens native calls over one reusable `grpc.aio` channel. For streaming requests, the gateway writes from the command loop and reads in a separate task. It sends trace observations to the browser and appends them to SQLite. Final statuses come from `call.code()` and `call.details()`.
- [Server](src/server.py) implements the RPCs. Carrier results are independent concurrent tasks. The basket calculator consumes every scan before returning. The live cart consumes actions while the promotion task can independently send updates. A lock orders mutations and writes on the response stream.
- [Shared domain](../../shared/basket.py) owns the catalog, integer-cent arithmetic, quantities and promotional pricing. Each basket belongs to one RPC.
- [Persistence](compose.yaml) is a per-project volume mounted only by the gateway. The native service is reachable on its private Compose network. There is no host port for gRPC.

Calls have a user-selected deadline of 1, 5 or 60 seconds. Cancelling calls invokes the native client cancellation. A browser disconnect cancels its active call. The browser reconnects to view saved events. If a gateway process stops before writing the final status, the next connection marks that call as interrupted, with no inferred gRPC status or duration. Price and quantity errors on the native server terminate the relevant call. An initial or mid-stream failure may leave a partial trace.

The Inspector records gateway timestamps relative to accepting the start command, before dispatching the call. Each event also records a wall-clock timestamp and a per-call sequence. **First response** is the elapsed time until the first decoded gRPC response at the gateway. **Final status time** is the elapsed time until the gateway observes the terminal gRPC status. **Send** records a message submitted to the client, and a failed stream write has a separate note. Sizes are the length in bytes of the serialized protobuf message at the gateway. This excludes gRPC framing, HTTP/2 framing and headers, and WebSocket traffic. The Inspector does not capture packets, measure transport bytes or assert when the server read a message.
