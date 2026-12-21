# Design patterns

The [system context](context.md) sets three requirements for the shared board. Participants need live cues scoped to their room, one confirmed result when edits overlap, and a way to recover when a connection breaks. The WebSocket solution combines the following patterns.

## Room-scoped publish/subscribe

**Problem and forces.** Several participants need the same activity. The publisher may join or leave independently of the recipients. Live motion is useful while it is fresh, while confirmed board changes must reach each participant or be recovered.

**Participants and interactions.** Publishers send events to a broker. Subscribers join a group and receive events addressed to that group. The broker owns membership and decides which members receive each event. Delivery policy can vary by event type.

**Fit and limits.** A room is the subscription group. One broker can keep the small room's membership in memory and route both live cues and confirmed changes. Fan-out work grows with room membership. A recipient can miss motion under backpressure. If the broker cannot keep sending confirmed state to a recipient, that recipient needs a new connection and a current snapshot. Invite-by-link access controls entry by knowledge of the room code.

**WebSocket mapping and evidence.** The Whiteboard Server binds each socket to one room. It forwards cursor and drag previews to peers and sends a confirmed board update to all connected room members, including the author. `@live` and the [movement experiment](../experiments/README.md#observe-movement-before-a-commit) show Bob's named cursor and dashed preview while his revision is steady. In the Inspector, follow **Drag preview**, **Commit · move**, and **Board update · move**. Charlie's separate room receives none of those frames.

**Alternative.** Use a shared pub/sub broker between app instances if participants in the same room need to connect to different servers. That adds cross-instance delivery and membership concerns. Edit ordering still needs its own authority.

## Authoritative server with serialized updates

**Problem and forces.** Two users can edit from the same visible state. The room needs a single result when moves overlap or when a move races with a delete. The UI must distinguish visible feedback from a confirmed change that survives a restart.

**Participants and interactions.** Clients submit edit intents to one authority. The authority processes intents in sequence, validates each against the current state, and publishes each accepted result. The backing store makes a successful transition durable before the authority acknowledges it.

**Fit and limits.** Serial processing gives each room a predictable revision sequence. Valid moves apply in server processing order, so the last accepted move determines the note position. A move processed after a delete fails because the note is gone. This policy can overwrite a collaborator's move and offers no offline editing. Full-board updates simplify the client and cost more bytes as the board grows.

**WebSocket mapping and evidence.** The Whiteboard Server uses synchronous SQLite access in one process. It applies the shared board rules against the current notes and atomically records accepted state and its receipt. `@live` checks one committed move and deletion. The [store test](../implementations/websocket/tests/board.test.js) checks competing moves and a move after deletion. The [conflict experiment](../experiments/README.md#inspect-a-conflicting-move) identifies which signals a browser can observe when deletion interrupts a drag.

**Alternative.** Use optimistic concurrency with an expected note or room version if overwriting a newer move is unacceptable. Clients would need a policy for rejected versions, such as showing the new state and asking users to retry. That introduces more visible conflicts under contention.

## Snapshot recovery with idempotent retries

**Problem and forces.** A connection can fail after an edit is saved but before its acknowledgement arrives. During the outage, others may keep editing. A reconnecting client needs the current board and a way to resolve uncertain edits without applying them twice.

**Participants and interactions.** The client keeps pending intents and stable operation IDs. The authority sends a current snapshot on rejoin. The client then retries pending intents. The authority records operation IDs with successful transitions and returns the original receipt for a recorded ID.

**Fit and limits.** The current board is enough to resume work in a small room. Recovery costs a full snapshot and depends on retaining successful receipts. A rejected edit ends its retry in the client. A missing room ends the session. Pending edits are held in the current page, and the store holds room state and receipts without a replayable history of all edits.

**WebSocket mapping and evidence.** The Browser App retries after **Board snapshot** using its private page key and original operation IDs. The Whiteboard Server scopes receipts to room, derived participant ID, and operation ID. In `@reconnect` and the [lost-acknowledgement experiment](../experiments/README.md#recover-after-a-lost-acknowledgement), the Inspector can show a revision 2 snapshot and then a duplicate revision 1 **Acknowledgement** while the board stays at revision 2. `@missing-room` and the [rejected rejoin experiment](../experiments/README.md#observe-a-rejected-rejoin) exercise the **Join rejected** boundary.

**Alternative.** Use a durable operation log and resume from a client checkpoint if collaborators need to replay missed edits or audit intermediate changes. This requires a retention policy and recovery behavior for clients whose checkpoints predate the retained history.

## How the solution combines them

The three patterns describe responsibilities and interactions independently of technology. The [container view](../implementations/websocket/architecture/container.md) maps them to the actual implementation, and the [sequences](../implementations/websocket/architecture/sequences.md) trace the messages.

WebSocket is the bidirectional transport protocol. The Lab defines its own JSON messages over it. The browser provides a native WebSocket API, and `ws` is the Node.js WebSocket library. Node.js is the server runtime. The Browser App uses plain JavaScript and DOM APIs, and the server uses `node:http` and `node:sqlite`. The implementation uses no application framework. Room-scoped publish/subscribe could also use server-sent events with a separate HTTP request path for commands. The same WebSocket connection in this solution supports fan-out, authoritative commits, and recovery.
