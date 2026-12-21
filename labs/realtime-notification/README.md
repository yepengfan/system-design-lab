# Coffee shop pickup notifications

How can a coffee shop tell each customer when their own drink is ready, within five seconds and without a refresh? Baristas update a pickup board and customers leave their tracking pages open. Each page should show only its own order and catch up after a brief interruption.

The choice is who starts each update. With [Server Push](../../patterns/server-push/README.md), the server sends it as soon as the order changes. With [Polling](../../patterns/polling/README.md), the page keeps asking. The answer depends mostly on how fresh the status must be and how many requests you can afford. The Lab builds both, so you can compare them.

## Start the Lab

Run these commands from the repository root with Docker and Docker Compose. Start one implementation, or both side by side.

| Implementation | Start | Staff counter |
| --- | --- | --- |
| Server Push over SSE | `./lab start sse` | [http://127.0.0.1:8080/](http://127.0.0.1:8080/) |
| Polling every two seconds | `./lab start polling` | [http://127.0.0.1:8090/](http://127.0.0.1:8090/) |

Each command opens the staff counter in your browser and prints its URL. If the default port is busy, `./lab` picks a free port and says so. To choose the port yourself, set `LAB_PORT`, for example `LAB_PORT=8095 ./lab start polling`.

## Check one implementation

These steps work the same way for both.

| Step | Expected observation |
| --- | --- |
| On the staff counter, create two orders. Click **Open customer view** on each. | Both customer pages show **Received**. |
| Click **Start preparing** on both orders, then **Mark ready** on the first. | The first page shows **Ready** within five seconds without a refresh. The second stays on **Preparing**. |
| Open **Inspector** on a customer page. | Each message shows its time, direction (`OUT` or `IN`) and type. Expand **Payload** for its content. |

## Compare Polling with Server Push

Start both implementations. Each has its own port, Compose project, network and data. Keep the two customer pages visible in separate windows, because browsers slow down polling in hidden tabs.

| Step | Expected observation |
| --- | --- |
| Create one order on each staff counter. | Each order appears only on its own counter. |
| Open both customer pages and expand **Inspector**. | SSE shows **Live updates** and **Requests sent: 2**, one for the order and one for the event stream. Polling shows **Polling every 2 seconds**. |
| Change nothing for 20 seconds. | SSE stays at 2 requests. Polling sends about 10 more, and every response says `unchanged`. |
| Click **Start preparing** on each counter. | The SSE page changes at once and logs one `IN` message with no new request. The polling page changes on its next poll, up to about two seconds later, and logs `Preparing · new`. |
| On the polling counter, create another order and open its customer page. Click **Start preparing** and **Mark ready** within the same two seconds. | The page can go straight from **Received** to **Ready**. Polling reads only the latest state. On the SSE page the same clicks always log both events. |

One run in Chromium 148 against local Docker on an Apple M5 Pro measured 20 staff actions per implementation at random moments, then one idle page for 60 seconds. The two implementations were measured one after the other.

| Measurement | SSE | Polling every 2 seconds |
| --- | ---: | ---: |
| Delay from staff confirmation to page update, median | under 1 ms | 1,164 ms |
| Delay, longest | under 1 ms | 1,951 ms |
| Requests to load the page | 2 | 1 |
| Requests during 60 idle seconds | 0 | 29 |

Both meet the five-second requirement. Polling costs steady requests and some delay, and SSE costs one open connection per page. Local delays leave out real network time, so treat them as a comparison of the two mechanisms. The Lab has not measured either one under many customers.

## Pause, resume and stop

| Command | Result |
| --- | --- |
| `./lab pause polling` | Stop the app and keep the orders. An open page keeps its last status and shows **Poll failed, retrying**. |
| `./lab resume polling` | Continue with the same orders and print the URL. Open pages recover on their own. If the port changed, they cannot, so the new URL opens. |
| `./lab stop polling` | Remove the containers, network and database volume. |

Use `sse` in place of `polling` for the other implementation. An open SSE page shows **Reconnecting** while paused. To clean up after the comparison, stop both.

## Go deeper

1. [Business constraints and system context](architecture/context.md)
2. [How the patterns apply here](architecture/patterns.md)
3. [SSE implementation](implementations/sse/README.md), with its [containers](implementations/sse/architecture/container.md), [sequences](implementations/sse/architecture/sequences.md) and [local deployment](implementations/sse/architecture/deployment.md)
4. [Polling implementation](implementations/polling/README.md), with its [containers](implementations/polling/architecture/container.md) and [sequences](implementations/polling/architecture/sequences.md)
5. [SSE reconnect and idle connection experiments](experiments/sse-reconnect.md)
6. Scenarios: [pickup notification](features/pickup.feature) for both implementations, [SSE recovery](implementations/sse/tests/features/replay.feature) and the [Polling contract](../../patterns/polling/contract.feature)

Update the architecture views and pattern discussion alongside any change that affects their architecture, protocol or behavior.

## Verify

```sh
./lab verify sse
./lab verify polling
```

Each command runs Python lint and strict type checks, the shared pickup scenario in Chromium, and that implementation's mechanism check: replay after a reconnect for SSE, and the Pattern Contract for polling. It then runs both implementations side by side to check that their data stays separate, survives a restart, and is gone after teardown. GitHub Actions runs the same commands and uploads the reports. Test services have no host ports. Local reports stay in `labs/realtime-notification/.reports/`.
