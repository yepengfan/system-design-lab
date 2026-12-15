# Coffee shop pickup notifications

How can a coffee shop tell each customer when their own drink is ready, within five seconds and without a refresh? Baristas update a pickup board and customers leave their tracking pages open. Each page should receive only its own order's updates and recover missed transitions after a brief interruption.

## Learning path

1. [Business constraints and system context](architecture/context.md)
2. [Design patterns: server push and cursor-based replay](architecture/patterns.md)
3. [SSE implementation](implementations/sse/README.md), [C4 containers](implementations/sse/architecture/container.md), [interaction sequences](implementations/sse/architecture/sequences.md) and [local deployment](implementations/sse/architecture/deployment.md)
4. [Reconnect and idle connection experiments](experiments/sse-reconnect.md)
5. [Pickup notification scenario](features/pickup.feature) and [SSE recovery scenario](implementations/sse/tests/features/replay.feature)
6. [Find the evidence in the running inspector](experiments/sse-reconnect.md#try-it-in-the-browser)

Update the architecture views and pattern discussion alongside any change that affects their architecture, protocol or behavior.

## Start the lab

Run these commands from the repository root with Docker and Docker Compose. The default experiment uses port 8080 and binds to loopback.

```sh
docker compose -f labs/realtime-notification/implementations/sse/compose.yaml -p pickup up --build --wait
```

Open the [staff counter](http://127.0.0.1:8080/). Create two orders and click **Open customer view** on both cards to open separate tabs. Start preparing both drinks, then mark the first one ready. Its customer sees **Ready** while the other customer continues to see **Preparing**. Open **Technical inspector** on a customer page to see connection activity, browser receive times, event IDs and types, and expandable JSON payloads.

```sh
# Pause and resume without deleting orders
docker compose -f labs/realtime-notification/implementations/sse/compose.yaml -p pickup stop
docker compose -f labs/realtime-notification/implementations/sse/compose.yaml -p pickup up -d --no-recreate --wait

# Delete this experiment's containers, network and database volume
docker compose -f labs/realtime-notification/implementations/sse/compose.yaml -p pickup down --volumes --remove-orphans
```

For an independent instance, run the following and open the [second counter](http://127.0.0.1:8081/). Use `-p pickup-peer` with the lifecycle commands to manage that instance separately. If 8080 is already in use, choose an available `PICKUP_PORT` and use that port in the browser.

```sh
PICKUP_PORT=8081 docker compose -f labs/realtime-notification/implementations/sse/compose.yaml -p pickup-peer up --build --wait
```

## Verify and experiment

```sh
./labs/realtime-notification/verify sse
```

This command runs Python lint and strict type checks for the implementation, the shared business scenario in Chromium, the SSE reconnect scenario, and the Compose lifecycle exercise across two isolated instances. GitHub Actions runs the same command and uploads reports and logs as a downloadable artifact. Test services have no host ports. Locally, reports and logs stay in `labs/realtime-notification/.reports/` after the test projects are removed.
