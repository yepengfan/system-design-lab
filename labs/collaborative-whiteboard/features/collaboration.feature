Feature: Collaborate on a shared whiteboard
  @live
  Scenario: A room sees cursors, a live drag and confirmed edits
    Given Alice and Bob share a new room and Charlie has a separate room
    When Alice adds a sticky note and starts dragging it
    Then Bob sees Alice's named cursor and the preview before Alice drops it
    When Alice drops and then deletes the note
    Then Bob sees the committed position and deletion without refreshing
    And Charlie sees only his own room throughout

  @reconnect
  Scenario: A disconnected participant catches up without repeating an edit
    Given Alice and Bob share a new room and Charlie has a separate room
    When Alice adds a note and loses the connection before its acknowledgement arrives
    And Bob adds a note while Alice is disconnected
    Then Alice reconnects to the latest board with exactly one copy of each note
    And Charlie sees only his own room throughout

  @missing-room
  Scenario: A participant can start over when their room has been deleted
    Given Alice and Bob share a new room and Charlie has a separate room
    When Alice adds a note and loses the connection before its acknowledgement arrives
    And Alice reconnects after her room becomes unavailable
    Then Alice sees the room error and can create a fresh board without carrying over the pending note
