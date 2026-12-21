# Polling containers

## C4 level 2

```mermaid
flowchart TB
    accTitle: C4 L2 Container view for Coffee shop pickup over polling
    Barista["Barista<br/>[Person]"]
    Customer["Customer<br/>[Person]"]
    subgraph Pickup["Coffee shop pickup [Software system boundary]"]
        StaffPage["Staff counter<br/>[Container: HTML and JavaScript]<br/>Lists orders and submits staff actions"]
        CustomerPage["Customer tracking page<br/>[Container: HTML and JavaScript]<br/>Polls one order, shows its status and inspector"]
        App["Pickup application<br/>[Container: Python and aiohttp]<br/>Serves pages, updates orders and answers polls"]
        DB[("Orders<br/>[Container: SQLite data store]<br/>Holds order state")]
    end
    Barista -->|"Creates and advances orders in a browser"| StaffPage
    Customer -->|"Views pickup progress in a browser"| CustomerPage
    StaffPage -->|"Lists, creates and advances orders<br/>HTTP and JSON"| App
    CustomerPage -->|"Requests the order every two seconds<br/>HTTP GET and JSON"| App
    App -->|"Reads and updates orders<br/>SQL via Python sqlite3"| DB
```

The boundary encloses the Lab's logical containers. **Person** identifies a human actor, rectangular **Container** nodes are running applications and the cylinder is a **Container** that stores data. Arrows point from the side that starts each interaction. No arrow leads from the application to the tracking page, because the application never starts one. Compare this with the [SSE container view](../../sse/architecture/container.md).

One Compose service runs the application, and SQLite is a file on that project's own volume. The browser reaches it on a loopback port. Another Compose project, such as the SSE implementation, has its own process, network and volume.
