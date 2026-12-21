Feature: Pickup notifications
  Scenario: Only the customer whose drink is ready gets notified
    Given customers are viewing orders 101 and 102 in separate browsers
    And both orders are being prepared
    When the barista marks order 101 as ready
    Then within 5 seconds customer 101 sees "Ready" without refreshing
    And customer 102 sees "Preparing" throughout those 5 seconds
