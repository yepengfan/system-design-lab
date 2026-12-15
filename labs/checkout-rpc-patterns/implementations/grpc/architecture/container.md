# Native gRPC container view

```mermaid
flowchart LR
    shopper["Shopper<br/>[Person]"]
    subgraph lab["Express Lane checkout lab [Software System]"]
        web["Checkout console and inspector<br/>[Container: browser JavaScript]<br/>Renders results and traces"]
        gateway["Gateway<br/>[Container: Python, aiohttp, grpc.aio]<br/>Serves the UI and observes native calls"]
        checkout["Checkout service<br/>[Container: Python, grpc.aio]<br/>Catalog, quotes and basket rules"]
        trace[("Trace store<br/>[Container: SQLite]<br/>Recorded events by tab session")]
    end
    shopper -->|"Scans, edits, finishes and inspects"| web
    web -->|"HTTP GET: page, assets and catalog"| gateway
    web -->|"WebSocket: JSON commands"| gateway
    gateway -->|"WebSocket: JSON events and history"| web
    gateway -->|"Native gRPC over HTTP/2: protobuf requests"| checkout
    checkout -->|"Native gRPC: protobuf responses and status"| gateway
    gateway -->|"SQLite: append, restore and clear trace"| trace
```

**C4 Level 2.** The labelled boundary encloses the Lab's logical containers. Rectangles are applications, the cylinder is the data store, and arrows name directed relationships. The browser console runs on the shopper's device. The Python native client runs inside the gateway. The checkout service keeps its basket in memory for each RPC. The gateway and the service use a Lab-local Python library for the catalog and domain rules. SQLite is accessed in-process by the gateway and stores gateway trace observations.

## Local deployment

```mermaid
flowchart LR
    browser["Local browser<br/>[Client device]"]
    subgraph docker["Local Docker host [Deployment node]"]
        subgraph a["checkout-grpc [Compose project]"]
            ga["Gateway"]
            ca["Checkout service"]
            va[("Trace volume")]
            ga -->|"Private network: port 50051"| ca
            ga -->|"Mounted SQLite files"| va
        end
        subgraph b["checkout-grpc-peer [Optional Compose project]"]
            gb["Gateway"]
            cb["Checkout service"]
            vb[("Trace volume")]
            gb -->|"Private network: port 50051"| cb
            gb -->|"Mounted SQLite files"| vb
        end
    end
    browser -->|"Loopback HTTP and WebSocket: 8767"| ga
    browser -->|"Loopback HTTP and WebSocket: 8768"| gb
```

The [Compose definition](../compose.yaml) starts one project by default. The optional peer is an independent copy with its own host port, networks and trace volume. The native service has no published port. Verification uses two temporary Compose projects with automatically assigned host ports, checks pause, resume, deletion and isolation, then removes those projects. The peer demonstrates isolation. Both copies run the same implementation.

See the [sequence diagrams](sequences.md) and the [code and protocol entry points](../README.md).
