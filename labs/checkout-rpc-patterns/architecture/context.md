# System context

A shopper at a self-checkout scans product barcodes, requests delivery quotes, finishes a basket or edits a live cart. The [design question](../README.md) is how much each side can send, and when, for each of those interactions.

```mermaid
flowchart LR
    accTitle: System context
    shopper["Shopper<br/>[Person]"]
    lab["Express Lane checkout lab<br/>[Software System]<br/>Product lookup, delivery quotes,<br/>basket totals and live cart"]
    shopper -->|"Scans, edits and inspects results"| lab
```

**C4 Level 1.** The software system box defines the Lab boundary. The person acts from outside it. An arrow names a directed usage relationship.

The system owns its seeded catalog, basket rules, simulated quote work, scheduled promotion, and technical inspector. There are no external software systems in the experiment. Swift, Parcel Post, and Green Route are names for deterministic computations inside the Lab. Barcode input comes from the shopper using the browser, and payment is outside the scenario.

Continue with the [interaction patterns](patterns.md) and the [concrete container view](../implementations/grpc/architecture/container.md).
