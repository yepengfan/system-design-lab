# Whiteboard experiments

Run all commands from the repository root. Run the experiments with the same Lab revision and record the commit, room sizes, actions, observed revisions, and any delays. These runs exercise behavior on one local machine. Follow the [interaction sequences](../implementations/websocket/architecture/sequences.md) to map the steps to messages.

## Observe movement before a commit

**Prediction.** Movement appears in Bob's room before Alice drops the note. Multiple pointer frames can deliver one visual drag, but only a successful commit advances the revision.

1. Run `./lab start websocket`, open the URL it prints, and join one room as Alice and Bob in separate tabs. Open a third tab from the root URL and create a different room as Charlie. Keep all three tabs visible if possible.
2. Add one note in Alice's room. In Alice and Bob, keep **Show sampled cursors** off and select **Clear** in the Inspector. Record the starting revision. Have Alice drag the note in a slow loop for two seconds and hold it. Check that Bob sees the colored cursor and a dashed preview while his revision stays at its starting value. Charlie's board and inspector should remain unchanged.
3. Release the handle. Record the first preview, commit, board update, and acknowledgement times, and the operation ID from the expanded rows. Verify the matching ID and a one-revision advance. Repeat with the same tabs and path, with **Show sampled cursors** enabled, to see what the activity feed filters.
4. Run `./lab verify websocket` to capture raw browser frame timelines. Compare the number of drag frames to the single move commit and use the timestamp differences as coarse local observations. The built-in Inspector samples previews once per drag and, when enabled, cursor frames at most once per second per direction and participant.

The visual preview stays responsive without persisting every mouse position. Both kinds of frames still share the socket, so these observations say little about latency on a congested connection or with a much larger board.

## Recover after a lost acknowledgement

**Prediction.** A disconnect can hide the acknowledgement of a successful edit. Rejoining loads Bob's newer board, and replaying Alice's pending operation returns its earlier receipt without another revision increase.

1. Run `./lab verify websocket`. The second browser scenario directs Alice through a test relay. It lets Alice create one note, drops that operation's acknowledgement after the server sends it, terminates her connection, and blocks later upgrades. Bob and Charlie connect to the app directly.
2. Once Alice's page shows **Reconnecting** and an upgrade has been blocked, Bob adds a note. The relay then restores Alice's network access. Alice should show two notes, with one copy of each. Charlie should keep his own separate note and receive no frames from Alice and Bob's room.
3. In `reconnect-frames.json`, compare `ack-dropped` at revision 1, Bob's revision 2 update, Alice's snapshot at revision 2, and the post-snapshot retry. The original and retry operation IDs match. The retry receives `duplicate: true` at revision 1, and Bob sees no second board update for Alice's operation.
4. To see process-level recovery in the UI, keep an inspector open with a known saved note, run `./lab pause websocket`, then `./lab resume websocket`. Observe the reconnect and the snapshot with the same revision and content.

A snapshot makes the board current without retaining a replayable stream of motion or intermediate edits. A system with audit requirements needs durable operation history and a recovery method for that history.

## Inspect a conflicting move

**Prediction.** Two valid moves are accepted in server processing order. A move processed after deletion is rejected without a revision increase.

1. Run `./lab verify websocket` and find `the server orders conflicting moves and rejects a move after deletion` in `verification.log`. The store test creates a note, submits two moves, verifies that the second position wins at revision 3, then deletes the note and verifies that a later move fails at revision 4.
2. In Alice and Bob's room, add a note and record its revision. Move it in Alice's tab, then in Bob's. Compare the two **Board update · move** rows in each Inspector. The revision advances once per move and both tabs show the final coordinates from Bob's update.
3. Have Bob start dragging a note while Alice deletes it. If Bob sees the delete before releasing the handle, his drag is cancelled. Look for **Board update · delete** and Bob's outgoing **Preview ended**. If Bob's move is submitted before his tab sees the delete but the server processes it after deletion, Bob gets **Edit rejected** with the reason and current revision. The store test fixes that order deterministically.

## Observe a rejected rejoin

**Prediction.** A rejoin to an absent room ends the previous session. Creating a new room starts at revision 0 with no previous pending edits.

1. Run `./lab verify websocket` and find [A participant can start over when their room has been deleted](../features/collaboration.feature) in `acceptance.json`. The relay drops Alice's acknowledgement, disconnects her tab, then forwards her rejoin with an absent room ID so the app produces its normal `join-error`.
2. In `missing-room-frames.json`, follow Alice's original `commit`, the rejoin followed by `join-error`, and the new room's `snapshot` at revision 0. Verify that the original operation ID occurs only once among Alice's outgoing commits.
3. The browser scenario verifies that the lobby displays the room error, clears the old invite, and lets Alice create an empty board. The Inspector hides with the previous workspace, so use the frame report for the rejection and the new Inspector for the new room's **Board snapshot**.

The verification command automatically removes its test projects. For manual experiments, close the participant tabs and run `./lab stop websocket` to delete the Lab's experiment data.
