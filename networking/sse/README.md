# Server-Sent Events (SSE)

An order-tracking page needs to show changes as they happen. This demo uses one HTTP response to push Paid, Shipped, and Delivered updates to a browser. The server plays a fixed sample sequence so you can inspect the stream and interrupt it without placing an order.

## Target AWS design

```mermaid
flowchart LR
    Browser["Browser EventSource"]
    DNS["Route 53 alias for sse.yepengfan.com"]
    subgraph Demo["Independent SSE stack"]
        ALB["Dedicated HTTPS ALB<br/>Ingress limited to one CIDR"]
        Task["ECS Fargate service<br/>Public subnets, public IP, no NAT"]
        ALB -->|"HTTP · streaming GET /events"| Task
    end
    Browser -.->|DNS lookup| DNS
    DNS -.->|Alias target| ALB
    Browser -->|HTTPS| ALB
```

The demo's own stack will own its network, ECS cluster, and ALB. At deploy time, it will read the hosted zone and wildcard ACM certificate ARN published by infra-foundation to SSM. The ALB will terminate HTTPS and use `GET /healthz` for target health checks. Its idle timeout must exceed the two-second keepalive interval with room for delays.

## Decisions and trade-offs

- **SSE** fits one-way server updates. Native `EventSource` handles retries and sends `Last-Event-ID` on reconnect. Each open page keeps a connection and uses server and proxy capacity.
- **WebSocket** fits a steady flow of messages in both directions, such as chat. The application owns reconnect and replay.
- **Polling** fits sparse updates and workflows that tolerate delay. Shorter intervals reduce staleness and increase requests, including when there are zero changes.
- **Replay** uses IDs 1, 2, and 3 from the fixed sequence. A reconnect resumes at the next ID, which can be served by any instance. A production feed needs durable event history and a way to resync after history expires.

Use a different transport for high-frequency client-to-server messages or binary payloads. Poll if periodic snapshots meet the freshness requirement.

## Failure modes

| Symptom | Cause and behavior |
| --- | --- |
| Updates arrive in a batch | A proxy may buffer the response. Check the route with `curl -N` and disable buffering on the streaming path. |
| Connection drops during quiet periods | A proxy or network can end an idle connection. Comment frames keep the stream active, including after delivery. The browser retries using its last received ID. |
| A cursor is unknown | The demo returns HTTP 400. Open a fresh stream to replay the fixed sequence. A page reload starts a new stream, since the demo keeps the cursor in the current EventSource instance. |

## Run locally

From `networking/sse/`, run `docker compose up --build` and open `http://localhost:8000`. If that port is in use, set `SSE_PORT` before starting Compose and use that port in the URLs below.

## Test

1. Watch the page advance from Paid to Shipped to Delivered. Use **Restart demo** to replay from the beginning.
2. Open Chrome DevTools' **Network** panel. Click **Restart demo**, then run `docker compose restart -t 0 sse` after Paid appears. Keep the page open. On the new `/events` request, check that `Last-Event-ID` matches the last event the browser received. The timeline should continue from that point.
3. Inspect the wire format and health endpoint from another terminal. Stop each streaming command with Ctrl+C. The first stream emits IDs 1, 2, and 3 in order, interleaved with keepalive comments. The resumed stream starts at ID 3 and emits only comments thereafter.

   ```sh
   curl -N http://localhost:8000/events
   curl -N -H 'Last-Event-ID: 2' http://localhost:8000/events
   curl --fail http://localhost:8000/healthz
   ```

For service checks, run from `networking/sse/service/` with uv installed.

```sh
uv sync --locked
uv run --locked ruff check .
uv run --locked ruff format --check .
uv run --locked mypy order_status tests
uv run --locked pytest
```

## Deploy

AWS deployment steps will arrive with this demo's CDK app and GitHub Actions workflow.

## Destroy and cost

Run `docker compose down` from `networking/sse/` to stop and remove the local demo's containers and network. AWS teardown steps will arrive with the demo's infrastructure. The planned AWS stack has ongoing ALB, Fargate, and public IPv4 charges while provisioned, even when the browser is closed. Destroy it after testing to stop those charges.
