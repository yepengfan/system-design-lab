# Local deployment

```mermaid
flowchart TB
    Browser["Browser [Execution environment]<br/>Staff counter and Customer tracking page"]
    subgraph Host["Local Docker host [Deployment node]"]
        subgraph Primary["pickup [Compose project]"]
            App["Pickup application [Container instance]<br/>aiohttp on port 8080"]
            DB[("Orders and event history [Data store instance]<br/>orders volume mounted at /data")]
            App -->|"SQLite file access"| DB
        end
        subgraph Peer["pickup-peer [Compose project]"]
            PeerApp["Pickup application [Container instance]<br/>aiohttp on port 8080"]
            PeerDB[("Orders and event history [Data store instance]<br/>separate orders volume mounted at /data")]
            PeerApp -->|"SQLite file access"| PeerDB
        end
    end
    Browser -->|"HTTP and SSE via 127.0.0.1:8081"| PeerApp
    Browser -->|"HTTP and SSE via 127.0.0.1:8080"| App
```

The boxes show where the [logical containers](container.md) run. Each Compose project groups a separate application process, network and named volume. The browser arrows show the published loopback ports from the [Lab launch commands](../../../README.md#start-the-lab). These are independent instances with separate data. The second instance exercises isolation. Streams do not fail over to it.

The [verification script](../../../verify) overlays [test Compose settings](../tests/compose.yaml) that remove host port publishing and assigns two unique project names. It checks that an order created in one project is absent from the other, then stops and starts the first project and verifies that its persisted order and event 2 can still be read with cursor 1. Removing that project's volume and recreating it clears its orders while the peer still has its data. This lifecycle check uses HTTP inside the app container. The browser reconnect experiment covers the inspector evidence separately.
