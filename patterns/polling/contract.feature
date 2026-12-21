Feature: Polling
  Scenario: Discover a change by asking again
    Given a client requests the current state at a set interval
    When the state changes on the server between two requests
    Then the server sends nothing until the client asks again
    And the response to the next request shows the change
