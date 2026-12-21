Feature: Choose a checkout interaction
  Scenario: A shopper looks up a known and an unknown barcode
    Given a fresh checkout in the browser
    When the shopper looks up barcode "1001"
    Then they see "Oat milk" and a final status of "OK"
    And the inspector shows the decoded Product and its payload size
    When the shopper looks up barcode "9999"
    Then they see "Unknown barcode 9999" and a final status of "NOT_FOUND"

  Scenario: A second checkout tab has its own trace
    Given a fresh checkout in the browser
    When the shopper looks up barcode "1001"
    Then they see "Oat milk" and a final status of "OK"
    When the shopper opens a second tab with the same browser storage
    Then the second tab can look up "1002" with an independent trace
    And the first tab keeps its original trace on reload

  Scenario: A shopper receives each delivery option as it becomes available
    Given a fresh checkout in the browser
    When the shopper requests delivery quotes
    Then Swift appears while the other carriers are pending
    And all three carriers eventually appear

  Scenario: A shopper can cancel the remaining delivery quotes
    Given a fresh checkout in the browser
    When the shopper requests delivery quotes
    Then Swift appears while the other carriers are pending
    When the shopper cancels the call
    Then the final status is "CANCELLED"
    And only one DeliveryQuote was received

  Scenario: A short deadline ends delivery quotes early
    Given a fresh checkout in the browser
    When the shopper requests delivery quotes with a one-second deadline
    Then the final status is "DEADLINE_EXCEEDED"
    And only one DeliveryQuote was received

  Scenario: The basket calculator waits until the shopper has finished scanning
    Given a fresh checkout in the browser
    When the shopper opens the basket calculator
    And the shopper scans barcode "1001"
    And the shopper scans barcode "1002"
    Then the basket summary is held while the request stream remains open
    When the shopper finishes sending
    Then they see "Total $11.30" and a final status of "OK"
    And the half-close precedes the sole BasketSummary

  Scenario: A live cart responds while the shopper keeps sending actions
    Given a fresh checkout in the browser
    When the shopper opens the live cart
    And the shopper scans barcode "1001"
    Then they see a cart update before finishing
    When the shopper scans barcode "1002"
    Then they see "Oat milk promotion applied" before finishing
    When the shopper removes barcode "1002"
    Then they see "Total $3.80" before finishing
    When the shopper finishes sending
    Then the final status is "OK"
    And the trace connects the original scan to two cart updates
