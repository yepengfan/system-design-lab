# WebSocket interaction sequences

Alice and Bob each run the Browser App from the [container view](container.md). Message labels use the Lab's JSON message names. Arrows to the Room Store represent in-process SQLite calls. The diagrams show the normal app flow, with test-only faults called out where they occur.

## Create and join a room

```mermaid
---
config:
  sequence:
    actorMargin: 30
    width: 130
    diagramMarginX: 12
    mirrorActors: false
---
sequenceDiagram
    accTitle: Create and join a room
    participant A as Browser App (Alice)
    participant S as Whiteboard Server
    participant D as Room Store
    participant B as Browser App (Bob)
    A->>S: join (create=true)
    S->>D: Create if absent and read board
    S->>S: Bind socket and derive public ID
    S-->>A: snapshot (board and members)
    Note over A,B: Alice shares the invite link
    B->>S: join (create=false)
    S->>D: Read the invited room
    S->>S: Bind socket and derive public ID
    S-->>B: snapshot (board and members)
    S-->>A: presence (members)
```

Each new socket opens at `/socket` before sending `join`. Each join carries the room ID, display name, and private page key. The server derives the public participant ID from the room and key. After joining, the socket is bound to that room. Another `join` or a frame naming a different room closes it with code 1008. The [lifecycle tests](../tests/lifecycle.js) verify the room binding and that the public presence ID cannot reclaim a participant. An invalid initial join or a missing room returns `join-error` and closes the socket.

**Evidence.** In the shared Given step in [Collaborate on a shared whiteboard](../../../features/collaboration.feature) and in step 1 of [Observe movement before a commit](../../../experiments/README.md#observe-movement-before-a-commit), find **Join room**, **Board snapshot**, **Connection** changing from Syncing to Connected, and **Presence** as Bob joins. The Inspector omits the private page key. Charlie creates a separate room and receives only his room's frames.

## Preview and commit a drag

```mermaid
---
config:
  sequence:
    actorMargin: 30
    width: 130
    diagramMarginX: 12
    mirrorActors: false
---
sequenceDiagram
    accTitle: Preview and commit a drag
    participant A as Browser App (Alice)
    participant S as Whiteboard Server
    participant D as Room Store
    participant B as Browser App (Bob)
    Note over A,B: The saved note starts at revision N
    loop Sample motion during the drag
        A->>S: cursor and preview (opId X)
        S-->>B: cursor and preview for Alice
    end
    alt Alice drops the note
        A->>S: commit move (opId X, position)
        S->>D: Validate move and save result
        D-->>S: Committed revision N+1
        S-->>A: board (opId X, revision N+1)
        S-->>B: board (opId X, revision N+1)
        S-->>A: ack (opId X, revision N+1)
    else Alice cancels the active drag
        A->>S: preview-end (opId X)
        S-->>B: preview-end for Alice
    end
```

Only the preview and the final move carry the drag operation ID. Bob renders the preview over the saved board and clears it when the matching board update or preview end arrives. A departing participant is removed from presence, and peers clear that participant's motion. The sender and server can skip cursor or preview frames when their buffers are backed up. If a recipient's queue is over the server threshold when a confirmed update is due, the server terminates that socket and the tab can recover by rejoining.

**Evidence.** [A room sees cursors, a live drag and confirmed edits](../../../features/collaboration.feature) checks preview before drop, the new position, deletion, and isolation. In [Observe movement before a commit](../../../experiments/README.md#observe-movement-before-a-commit), match **Drag preview**, **Commit · move**, **Board update · move**, and **Acknowledgement** by operation ID. Enable **Show sampled cursors** for **Cursor sample** rows. The Inspector samples motion, and `live-frames.json` records the browser frame timeline.

## Resolve competing edits

```mermaid
---
config:
  sequence:
    actorMargin: 30
    width: 130
    diagramMarginX: 12
    mirrorActors: false
---
sequenceDiagram
    accTitle: Resolve competing edits
    participant A as Browser App (Alice)
    participant S as Whiteboard Server
    participant D as Room Store
    participant B as Browser App (Bob)
    Note over A,B: Both tabs edit the same note
    A->>S: commit move or delete
    S->>D: Apply Alice's operation first
    D-->>S: Committed revision N+1
    S-->>A: board N+1, then ack
    S-->>B: board N+1
    Note over S,B: Bob's move arrives next
    B->>S: commit move
    S->>D: Validate move at revision N+1
    alt Alice moved the note
        D-->>S: Saved revision N+2
        S-->>A: board N+2
        S-->>B: board N+2, then ack
    else Alice deleted the note
        D-->>S: Note is missing
        S-->>B: reject (reason, revision N+1)
        S-->>A: preview-end for Bob's operation
    end
```

The server decides by processing order and current state. The commits carry no expected revision. Bob's move can already be in flight when Alice's board update arrives. If the delete reaches Bob while he is still dragging, the Browser App cancels that drag before it can send the move. If the server rejects a submitted move, Bob's tab clears the pending operation and displays the reason. The rejection leaves the board at its current revision and carries no snapshot.

**Evidence.** [Inspect a conflicting move](../../../experiments/README.md#inspect-a-conflicting-move) links the [store test](../tests/board.test.js) for deterministic conflict ordering with a manual browser check. Two accepted moves give two **Board update · move** rows at successive revisions. If a late move reaches the server after a delete, its author gets **Edit rejected** with the operation ID, current revision, and reason. The shared `@live` scenario confirms committed changes and deletion without asserting the race.

## Reconnect after an acknowledgement is lost

```mermaid
---
config:
  sequence:
    actorMargin: 30
    width: 130
    diagramMarginX: 12
    mirrorActors: false
---
sequenceDiagram
    accTitle: Reconnect after an acknowledgement is lost
    participant A as Browser App (Alice)
    participant S as Whiteboard Server
    participant D as Room Store
    participant B as Browser App (Bob)
    A->>S: commit create (opId X)
    S->>D: Save note and receipt at rev 1
    S-->>A: board at revision 1
    S-->>B: board at revision 1
    S--xA: ack for X lost on disconnect
    B->>S: commit create
    S->>D: Save note and receipt at rev 2
    S-->>B: board at revision 2, then ack
    A->>S: join (same page key)
    S->>D: Read current board
    S-->>A: snapshot at revision 2
    A->>S: Retry commit (same opId X)
    S->>D: Look up receipt for X
    D-->>S: Original receipt at revision 1
    S-->>A: ack (duplicate=true, rev 1)
```

After a close, the open tab disables edits and retries the connection with backoff. The snapshot replaces the tab's board before it retries pending operations. If an operation has no receipt, the server treats the retry as a new submission and evaluates it against the current board. A duplicate receipt only clears the pending operation and produces no board broadcast. The revision in that acknowledgement identifies the original commit.

**Evidence.** [A disconnected participant catches up without repeating an edit](../../../features/collaboration.feature) and [Recover after a lost acknowledgement](../../../experiments/README.md#recover-after-a-lost-acknowledgement) use a relay to drop the original acknowledgement. Compare **Connection** (Reconnecting, Syncing, Connected), **Board snapshot** at revision 2, and **Acknowledgement** marked duplicate at revision 1. `reconnect-frames.json` includes the relay fault and shows the original and retried commits with matching operation IDs.

## Reject a rejoin when the room is gone

```mermaid
---
config:
  sequence:
    actorMargin: 30
    width: 130
    diagramMarginX: 12
    mirrorActors: false
---
sequenceDiagram
    accTitle: Reject a rejoin when the room is gone
    participant A as Browser App (Alice)
    participant S as Whiteboard Server
    participant D as Room Store
    Note over A,D: Pending edit, room absent
    A->>S: join (create=false)
    S->>D: Read the invited room
    D-->>S: No such room
    S-->>A: join-error with reason
    S-->>A: Close with code 1008
    A->>A: Stop retries and return to lobby
    A->>S: join new room (create=true)
    S->>D: Create fresh room and read it
    S-->>A: snapshot at revision 0
```

**Evidence.** [A participant can start over when their room has been deleted](../../../features/collaboration.feature) uses a relay to route the rejoin to an absent room ID. In [Observe a rejected rejoin](../../../experiments/README.md#observe-a-rejected-rejoin), look for `join-error` in `missing-room-frames.json` and the missing-room alert in the lobby. The Inspector records **Join rejected** before the workspace is hidden. Creating the new room clears that trace and starts with a new **Board snapshot** at revision 0. The old operation is never retried into the new room.
