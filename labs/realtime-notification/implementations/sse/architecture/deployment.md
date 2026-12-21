# Local deployment

```mermaid
flowchart TB
    accTitle: Local deployment
    Browser["Browser [Execution environment]<br/>Staff counter and Customer tracking page"]
    subgraph Host["Local Docker host [Deployment node]"]
        subgraph Lab["lab-sse [Compose project]"]
            App["Pickup application [Container instance]<br/>aiohttp on port 8080"]
            DB[("Orders and event history [Data store instance]<br/>orders volume mounted at /data")]
            App -->|"SQLite file access"| DB
        end
    end
    Browser -->|"HTTP and SSE via 127.0.0.1:8080 by default"| App
```

The boxes show where the [logical containers](container.md) run. The `lab-sse` Compose project that `./lab start sse` creates groups the application process, network and named volume. The browser arrow shows the published loopback port from the [Lab launch command](../../../README.md#start-the-lab). Other Labs run beside it in their own projects with separate data.

`./lab verify sse` runs the [verification script](../../../verify), which overlays [test Compose settings](../tests/compose.yaml) that remove host port publishing and runs the polling implementation beside it in a second project. It checks that an order created in one project is absent from the other, then stops and starts the first project and verifies that its persisted order and event 2 can still be read with cursor 1. Removing that project's volume and recreating it clears its orders while the peer still has its data. This lifecycle check uses HTTP inside the app container. The browser reconnect experiment covers the inspector evidence separately.
