# Whiteboard experiments

Run both experiments with the same Lab revision and record the commit, room sizes, actions, observed revisions, and any delays. These runs exercise behavior on one local machine.

## Observe movement before a commit

**Prediction.** Movement appears in Bob's room before Alice drops the note. Multiple pointer frames can deliver one visual drag, but only a successful commit advances the revision.

1. Start the Lab and join one room as Alice and Bob in separate tabs. Open a third tab from the root URL and create a different room as Charlie. Keep all three tabs visible if possible.
2. Add one note in Alice's room. In Alice and Bob, keep **Show sampled cursors** off and select **Clear** in the Inspector. Record the starting revision. Have Alice drag the note in a slow loop for two seconds and hold it. Check that Bob sees the colored cursor and a dashed preview while his revision stays at its starting value. Charlie's board and inspector should remain unchanged.
3. Release the handle. Record the first preview, commit, board update, and acknowledgement times, and the operation ID from the expanded rows. Verify the matching ID and a one-revision advance. Repeat with the same tabs and path, with **Show sampled cursors** enabled, to see what the activity feed filters.
4. Run `./verify websocket` to capture raw browser frame timelines. Compare the number of drag frames to the single move commit and use the timestamp differences as coarse local observations. The built-in Inspector samples previews once per drag and, when enabled, cursor frames at most once per second per direction and participant.

The visual preview stays responsive without persisting every mouse position. Both kinds of frames still share the socket, so these observations say little about latency on a congested connection or with a much larger board.

## Recover after a lost acknowledgement

**Prediction.** A disconnect can hide the acknowledgement of a successful edit. Rejoining loads Bob's newer board, and replaying Alice's pending operation returns its earlier receipt without another revision increase.

1. Run `./verify websocket`. The second browser scenario directs Alice through a test relay. It lets Alice create one note, drops that operation's acknowledgement after the server sends it, terminates her connection, and blocks later upgrades. Bob and Charlie connect to the app directly.
2. Once Alice's page shows **Reconnecting** and an upgrade has been blocked, Bob adds a note. The relay then restores Alice's network access. Alice should show two notes, with one copy of each. Charlie should keep his own separate note and receive no frames from Alice and Bob's room.
3. In `reconnect-frames.json`, compare `ack-dropped` at revision 1, Bob's revision 2 update, Alice's snapshot at revision 2, and the post-snapshot retry. The original and retry operation IDs match. The retry receives `duplicate: true` at revision 1, and Bob sees no second board update for Alice's operation.
4. To see process-level recovery in the UI, keep an inspector open with a known saved note, run `./lab pause`, then `./lab resume`. Observe the reconnect and the snapshot with the same revision and content.

A snapshot makes the board current without retaining a replayable stream of motion or intermediate edits. A system with audit requirements needs durable operation history and a recovery method for that history.

The verification command automatically removes its test projects. For manual experiments, close the participant tabs and run `./lab down` to delete the Lab's experiment data.
