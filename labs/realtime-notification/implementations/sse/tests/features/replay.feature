Feature: Server-Sent Events recovery
  Scenario: The original EventSource replays every missed order event
    Given a customer receives event 1 for a new order
    When the customer's TCP stream is interrupted and retries are blocked
    And the barista starts preparing the order and marks it ready while the customer is offline
    And connectivity is restored for that stream
    Then the original EventSource reconnects with Last-Event-ID 1
    And receives events 2 and 3 in order
