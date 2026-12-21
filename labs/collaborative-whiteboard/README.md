# Collaborative whiteboard

**How can a single bidirectional WebSocket keep remote cursors and drag previews responsive while preserving confirmed edits through disconnects?**

Two teammates can work on a shared canvas without refreshing. While Alice drags a sticky note, Bob should see her cursor and a moving preview before she releases it. After Alice receives an acknowledgement, the note should survive a shutdown of the app process. If Alice loses her connection while Bob makes changes, her open tab should recover the current board without duplicating an earlier edit.

## Start

From the repository root, with Docker and Docker Compose available:

```sh
./lab start websocket
```

The whiteboard opens in your browser, normally at [http://127.0.0.1:8766/](http://127.0.0.1:8766/). If port 8766 is busy, `./lab` picks a free port and says so.

## Acceptance steps

| Step | Action | Expected observation |
| --- | --- | --- |
| 1 | Enter **Alice** and select **Create room**. Select **Open participant tab**, move that tab to its own window, enter **Bob**, and select **Join room**. | Both windows show **Connected** and **2 online**. |
| 2 | As Alice, add a sticky note. Drag it by its dotted handle and keep holding. | Bob sees a dashed preview move while the saved note stays in place, faded. **Rev** stays the same in both windows. |
| 3 | Release the note. | The note moves for Bob and **Rev** advances by one in both windows. Alice's Inspector shows **Commit · move**, **Board update · move**, and **Acknowledgement** with the same operation ID. |
| 4 | As Bob, move the note. | Alice sees the move and **Rev** advances by one. |
| 5 | Leave both windows open. Run `./lab pause websocket`, then `./lab resume websocket`. | Both windows show **Reconnecting**, then **Connected**, with the same note and revision. |

The newest Inspector entry is at the top. Expand a row to view its full operation ID, time, connection state, and message details. The note handle also supports arrow keys.

## Pause, resume, and stop

| Command | Result |
| --- | --- |
| `./lab pause websocket` | Stop the app and keep the saved rooms and receipts. |
| `./lab resume websocket` | Continue with the same data and print the URL. |
| `./lab stop websocket` | Remove the containers, network, and saved room data. |

Resume keeps the previous port when it is free. If the port changes, open tabs cannot follow it. In the new page that opens, paste the old invite link and join the room again.

## Learning path

1. [Use case and constraints](architecture/context.md)
2. [Architecture patterns](architecture/patterns.md)
3. [WebSocket containers and local deployment](implementations/websocket/architecture/container.md), [interaction sequences](implementations/websocket/architecture/sequences.md), and [implementation notes](implementations/websocket/README.md)
4. [Experiments and Inspector evidence](experiments/README.md)

Update the affected patterns and diagrams in the same PR as changes to architecture, protocol, or behavior.

## Follow an edit

1. During a drag, the client sends throttled `preview` frames carrying its drag operation ID. The server forwards them only to the other participants in that room. The dotted outline indicates a preview.
2. On pointer release, the client sends a `commit` with the same ID and final position. The server runs the [Lab's board rules](shared/board.js), advances the revision, and writes the new board and the operation receipt in one SQLite transaction.
3. After the write, the server sends a `board` update to the room and an `ack` to the sender. In the inspector, the acknowledgement's revision identifies when that operation was committed.
4. After a connection closes, the same page rejoins the same room and waits for a fresh `snapshot`. It then retries any unacknowledged commits with their original IDs. If SQLite already has the operation receipt, the server returns its original revision with `duplicate: true`. This recovery can show a snapshot at revision 2 followed by a duplicate acknowledgement for revision 1. The board stays at revision 2.

The server applies valid commits in arrival order. If two people move the same note, the last accepted move sets its position. If a delete arrives first, the later move is rejected. An operation ID is scoped to the room and browser participant. Joining binds the socket to one room, and the invite link carries that room's full code. This local Lab uses invite-by-link access, with no accounts. Each tab keeps a private reconnect key and peers see only a derived presence ID. Reconnect retries are held in the open tab, so reloading or closing it can discard edits still waiting for an acknowledgement. If a room has been erased, the tab returns to the lobby with an explanation and discards that room's pending edits.

See the [implementation notes](implementations/websocket/README.md) for the code and persistence boundaries. The [experiments](experiments/README.md) describe how to observe preview timing, retry after a lost acknowledgement, and check which room data survives a restart.

## Verification and failure reports

From the repository root, `./lab verify websocket` runs the shared [Gherkin scenarios](features/collaboration.feature) in Chromium with separate browser contexts for Alice, Bob, and Charlie. It also checks the ordering and duplicate rules, blocks a room change on an attached socket, and exercises pause, resume, isolated instances, and teardown. The verification command keeps reports under `.reports/run.*/` and uses temporary Compose projects with no published ports.

Read `verification.log` for the failing step and `acceptance.json` for scenario status. The run directory also includes app logs, browser frame timelines, the injected fault timeline, and screenshots for failed scenarios whose browsers started. Verification exits nonzero if checks or cleanup fail. Existing walkthrough data and past reports remain available.
