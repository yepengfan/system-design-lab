# System context

The barista needs to update a pickup order as the drink moves from Received to Preparing to Ready. The customer should see Ready on the open tracking page within five seconds without refreshing. Someone else's pickup order should stay unaffected. If the page briefly loses connectivity, it should catch up once it is back. The implementations differ in how much they recover: SSE replays each transition recorded while the page was away, and polling shows the latest state.

## C4 level 1

```mermaid
flowchart TB
    Barista["Barista<br/>[Person]"]
    Customer["Customer<br/>[Person]"]
    Pickup["Coffee shop pickup<br/>[Software system]"]
    Barista -->|"Creates orders and updates preparation status"| Pickup
    Customer -->|"Opens a tracking link for their order"| Pickup
    Pickup -->|"Shows current pickup progress on the open page"| Customer
```

The **Software system** box defines the scope of the Lab, including the staff counter, customer tracking page and order state. **Person** marks an actor outside that scope. Arrows show an actor's use of the system or a result the system delivers. The local Lab has no external software system dependencies. The barista shares the tracking link and the customer keeps the page open. The Lab provides neither a separate messaging channel nor authentication. Order isolation here means routing updates by the order in the tracking URL.

Continue to the [design patterns](patterns.md).
