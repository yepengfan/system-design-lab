# Coffee shop pickup notifications

How can a coffee shop tell each customer when their own drink is ready, within five seconds and without a refresh? Baristas update a pickup board and customers leave their tracking pages open. This Lab uses server-sent events (SSE) for immediate, one-way updates with replay after brief outages. The number of simultaneous open tabs and the importance of seeing every missed transition can change that choice.

## Start the lab

Run these commands from the repository root with Docker and Docker Compose. The default experiment uses port 8080 and binds to loopback.

```sh
docker compose -f labs/realtime-notification/implementations/sse/compose.yaml -p pickup up --build --wait
```

Open the [staff counter](http://127.0.0.1:8080/). Create two orders and click **Open customer view** on both cards to open separate tabs. Start preparing both drinks, then mark the first one ready. Its customer sees **Ready** while the other customer continues to see **Preparing**. Open **Technical inspector** on a customer page to see connection activity, browser receive times, event IDs and types, and expandable JSON payloads.

```sh
# Pause and resume without deleting orders
docker compose -f labs/realtime-notification/implementations/sse/compose.yaml -p pickup stop
docker compose -f labs/realtime-notification/implementations/sse/compose.yaml -p pickup start --wait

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

This command runs Python lint and strict type checks for the implementation, the shared business scenario in Chromium, the SSE reconnect scenario, and the Compose lifecycle exercise across two isolated instances. The same command can run in CI once GitHub discovery is wired up. Test services have no host ports. Reports and logs stay in `labs/realtime-notification/.reports/` after the test projects are removed.

- [Follow a staff update through SQLite and the EventSource client](implementations/sse/README.md).
- [Interrupt a live stream, inspect its replay, and measure idle connection cost](experiments/sse-reconnect.md).
