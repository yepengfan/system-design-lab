# System context

Two teammates use a shared whiteboard to discuss and organize ideas. A participant can create a room and share its invite link. An invited teammate can join, see who is present, follow live cursors and note drags, and create, move, or delete notes. Either participant can inspect the traffic from the board.

**Design question.** How can collaborators see movement before a note is dropped, recover confirmed edits after an interruption, and keep activity within the intended room?

## C4 L1 system context for Collaborative Whiteboard

```mermaid
flowchart TB
    accTitle: C4 L1 system context for Collaborative Whiteboard
    Alice["[Person] Room creator<br/>Creates a room and shares its invite"]
    Bob["[Person] Invited teammate<br/>Joins by invite and edits the board"]
    Board["[Software System] Collaborative Whiteboard<br/>Shows live room activity and saves accepted edits"]
    Alice -->|"Creates room, edits board, inspects activity"| Board
    Bob -->|"Joins room, edits board, inspects activity"| Board
    Alice -->|"Shares the invite link"| Bob
```

The C4 Level 1 diagram identifies people and the software system. Arrows show who initiates each interaction. Participants share the invite themselves. The local Lab depends on no external software system for accounts, invitations, or storage. In the experiments, Charlie uses the same system in a separate room to check isolation.

The Lab assumes small, invite-by-link rooms and connected editing. Remote motion may be skipped. Confirmed edits survive an app restart with the same data volume. An open tab recovers the current board after reconnecting, and closing or reloading that tab can lose its pending edits. The [design patterns](patterns.md) explain how these requirements shape the solution.
