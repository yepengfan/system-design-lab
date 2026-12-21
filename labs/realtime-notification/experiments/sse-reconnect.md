# Replay a disconnected pickup stream

**Question.** Will an existing order page receive both missed updates in order after a brief network interruption? The prediction is that a browser that received event 1 will resume from that cursor and receive events 2 and 3.

## Try it in the browser

1. Start the [Lab](../README.md), make a fresh order, and open its customer link. Expand **Inspector**. Wait for **Live updates** and event **#1 · status**. Expand **Payload** to see the JSON for `Received`.
2. In Chromium, open DevTools on the customer tab only. In **Network**, change throttling to **Offline**. Keep the staff tab online and leave the customer page open. Wait for **Reconnecting** in the inspector. Check that #1 is still the newest event. If the browser leaves the established request open, use the automated TCP experiment below to force the interruption.
3. In the staff tab, select **Start preparing**, then **Mark ready** on that order. The customer page still shows **Received**. Restore **No throttling** on the customer tab.
4. Watch **Live updates** return and expand event #2 and #3. Their payloads should be `Preparing` and `Ready`, in that order. Browser receive timestamps may be nearly identical because the server replays both immediately. In the reconnect request's headers, look for `Last-Event-ID: 1`.
5. Close the customer tab and run the Lab's teardown command when finished.

For wire evidence, copy the customer URL and use its final path segment below. `curl -iN` displays headers and flushes each body chunk as it arrives. Wait ten seconds to see `: heartbeat`, then stop it with Ctrl+C.

```sh
printf 'Paste the customer order ID and press Enter\n'
IFS= read -r order_id
curl -iN "http://127.0.0.1:8080/api/orders/$order_id/events"
curl -iN -H 'Last-Event-ID: 1' "http://127.0.0.1:8080/api/orders/$order_id/events"
```

The second command asks the server to omit event 1. It helps inspect the server's cursor behavior independently of the browser.

## Repeat with automated assertions

Run `./labs/realtime-notification/verify sse` from the repository root. The [SSE scenario](../implementations/sse/tests/features/replay.feature) runs a real Chromium page through a small TCP gate. The gate closes established sockets and aborts browser retries before sending any HTTP response. The staff browser still reaches the app directly. The test observes `CONNECTING` on the original EventSource and records a blocked retry before advancing the order. It checks the stalled customer view, verifies the successful reconnect's cursor, and checks the exact sequence of native events and the visible inspector payload. The [business scenario](../features/pickup.feature) separately checks the five-second pickup window and watches a second customer's status for the entire window. In one local run, the Ready DOM update arrived 35 ms after the successful staff response. The second customer stayed Preparing for all five seconds, and the original EventSource received both missed updates.

## Idle connection cost

Use a clean project and keep browser tabs closed during this run. The probe opens 0, 8, then 32 streams on a single order without advancing it. It samples server process RSS and counts HTTP body bytes through the first ten-second heartbeat, omitting headers, HTTP chunk framing and TCP overhead. Each populated sample uses one request per subscriber.

```sh
PICKUP_PORT=8082 docker compose -f labs/realtime-notification/implementations/sse/compose.yaml -p pickup-metrics up --build --wait
docker compose -f labs/realtime-notification/implementations/sse/compose.yaml -p pickup-metrics exec -T app python - < labs/realtime-notification/experiments/idle-streams.py
docker compose -f labs/realtime-notification/implementations/sse/compose.yaml -p pickup-metrics down --volumes --remove-orphans
```

One local ARM64 Docker run on a four-CPU, 5 GiB Colima VM used Python 3.13 and aiohttp 3.13.3.

| Idle subscribers | Initial body bytes | First heartbeat bytes | Server RSS (KiB) | Sample (s) |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 0 | 0 | 45,348 | 10.01 |
| 8 | 496 | 104 | 45,348 | 10.02 |
| 32 | 1,984 | 416 | 45,348 | 10.01 |

Each stream used 62 body bytes for the retry hint and first event, and 13 bytes for the heartbeat. RSS showed no measurable change in this short sample. The persistent sockets still grew from 8 to 32. As a calculation, polling every five seconds over the same ten-second idle interval would make two additional requests per subscriber after the initial fetch and use fewer long-lived connections.

SSE fits one-way updates with a short delivery window and a manageable number of open pages. More simultaneous tabs, buffering intermediaries or high reconnect rates would warrant a larger load test. Measure latency distributions, file descriptor use, process memory and reconnect bursts before sizing a production deployment. A relaxed freshness target and tolerance for skipping intermediate states would make polling a better fit. [Compare polling with Server Push](../README.md#compare-polling-with-server-push) measures both.
