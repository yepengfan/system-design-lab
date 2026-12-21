Feature: Server Push
  Scenario: Deliver updates without polling
    Given a client has established a subscription
    When the subscribed server state changes
    Then the client receives the update on the open channel
    And the client sends no new request to retrieve that update
