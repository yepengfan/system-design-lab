# WebSocket implementation

The Lab serves one browser application and one WebSocket endpoint at `/socket`. From the repository root, run it with `./lab start websocket` and check it with `./lab verify websocket`. The [Lab README](../../README.md) gives the acceptance steps and lifecycle commands. The images build from the Lab root so the app and verifier can load the same board rules and locked dependencies.

Read the [design patterns](../../architecture/patterns.md), then use the [container and deployment views](architecture/container.md) and [interaction sequences](architecture/sequences.md) to follow the implementation.

| Entry point | Responsibility |
| --- | --- |
| [board.js](src/public/board.js) | Pointer capture, sticky notes, connection state, and retrying pending operations after a snapshot. |
| [inspector.js](src/public/inspector.js) | Recent sent, received, and connection observations, plus details on each message. |
| [server.js](src/server.js) | Room-bound sockets, ephemeral fan-out, presence, and routing for commits, updates, and acknowledgements. |
| [store.js](src/store.js) | SQLite room revision and notes, with a receipt per room, participant, and accepted operation ID. |
| [Shared rules](../../shared/board.js) | Validates and applies create, move, and delete operations within the board bounds. |

## Message flow

| Flow | Frames | Meaning |
| --- | --- | --- |
| Browser → server | `join` | Bind the socket to a room and a private page key, optionally creating the room. |
| Server → browser | `snapshot`, `presence` | Initial or recovered board and revision, plus current room membership. |
| Browser → server → peers | `cursor`, `pointer-clear`, `preview`, `preview-end` | Transient movement or its end. The browser samples movement about every 45 ms while events arrive and skips movement when its send buffer backs up. |
| Browser → server | `commit` | Create, move, or delete with an operation ID and note ID. |
| Server → room | `board` | Confirmed board, revision, and cause. Sent for each new accepted operation. |
| Server → sender | `ack`, `reject` | A persisted receipt or an explanation of why the edit could not be applied. |

WebSocket preserves frame ordering within a connection. Preview frames share that ordered connection with commits, so a frame already queued can still delay a commit. The client bounds the amount of queued disposable motion. The server skips cursor and preview frames for slow recipients and disconnects a recipient whose send queue is full when a durable update is due. The recipient rejoins and loads the current board.

Revisions count accepted operations. The synchronous `node:sqlite` store runs in a single server process, so commit handlers execute serially. A transaction writes the new revision, notes and receipt before any success response. SQLite WAL mode and full synchronous writes are used on the project's named volume. If the connection closes before the receipt arrives, the client can retry after resync. Transient frames and presence live only in memory. When a socket leaves, peers clear its previews and cursor.

The server hashes the room ID and private page key to derive the public participant ID. The same open tab can reclaim its receipt namespace across disconnects and server restarts. Presence reports the derived ID, and the inspector omits the private key.

A full snapshot on each confirmed edit keeps the implementation inspectable and costs bytes as the board grows. The Lab caps rooms at 100 notes and retains receipts until teardown. Scaling beyond a small room would call for measuring memory, commit latency, and queued bytes before choosing deltas, receipt retention, or a multi-server architecture. This local setup assumes one app instance per database volume.
