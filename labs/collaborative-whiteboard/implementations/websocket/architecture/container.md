# WebSocket solution containers

This C4 Level 2 view expands the [Collaborative Whiteboard system](../../../architecture/context.md). Alice and Bob run separate instances of the same Browser App. The Inspector is part of that app.

## C4 L2 containers for the WebSocket solution

```mermaid
flowchart TB
    accTitle: C4 L2 containers for the WebSocket solution
    People["[Person] Room participants<br/>Room creator and invited teammates"]
    subgraph Board["Collaborative Whiteboard [Software System boundary]"]
        direction TB
        Browser["[Container: Web Application] Browser App<br/>HTML, CSS and JavaScript<br/>Renders the board and Inspector, keeps pending edits"]
        Server["[Container: Server Application] Whiteboard Server<br/>Node.js with node:http and ws<br/>Binds rooms, routes events and orders edits"]
        Store[("[Container: Data Store] Room Store<br/>SQLite via node:sqlite<br/>Persists rooms, revisions, notes and receipts")]
        Browser -->|"HTTP GET / and browser assets"| Server
        Browser -->|"WebSocket /socket<br/>JSON join, motion and commits"| Server
        Server -->|"WebSocket /socket<br/>JSON snapshots, presence, motion and edit results"| Browser
        Server -->|"In-process SQL reads and transactions"| Store
    end
    People -->|"Use the Browser App and its Inspector"| Board
```

**Legend.** Brackets identify C4 element types. The enclosing box marks the software system boundary. Arrows follow the direction of requests or pushed messages. The HTTP arrow omits the asset response, and both WebSocket arrows use the same connection per tab.

The [Whiteboard Server](../src/server.js) serves browser assets and upgrades same-origin browser requests for `/socket`. It owns transient membership, checks the room on incoming frames, and broadcasts across that room. The [Browser App](../src/public/board.js) uses the server's board state, renders previews separately, and replays pending commits after a snapshot. The [Room Store](../src/store.js) is embedded in the server process and uses SQLite WAL mode with full synchronous writes. Board edits and successful receipts share a transaction. The [implementation notes](../README.md#message-flow) list the wire messages.

## Local deployment and isolation

```mermaid
flowchart TB
    accTitle: Local deployment and isolation
    Browser["[Execution Environment] Local browser<br/>Browser App tabs for each instance"]
    subgraph First["[Deployment Node] Default Compose project"]
        direction TB
        App["[Container Instance] Whiteboard Server"]
        DB[("[Container Instance] Room Store<br/>Project volume at /data")]
        App -->|"SQLite file I/O"| DB
    end
    subgraph Second["[Deployment Node] Second Compose project"]
        direction TB
        Peer["[Container Instance] Whiteboard Server"]
        PeerDB[("[Container Instance] Room Store<br/>Separate project volume at /data")]
        Peer -->|"SQLite file I/O"| PeerDB
    end
    Browser -->|"HTTP and WebSocket to server<br/>127.0.0.1:8766"| First
    Browser -->|"HTTP and WebSocket to server<br/>127.0.0.1:8767 in the example"| Second
```

The deployment view shows a browser and two independent Compose projects in the local Docker environment. Each project has one app service with SQLite in its process, its own network, and a project-local named volume. The [Lab commands](../../../README.md#start-and-try-it) can run either board independently. The [lifecycle checks](../tests/lifecycle.js) exercise project isolation and persistence in port-free verification projects.
