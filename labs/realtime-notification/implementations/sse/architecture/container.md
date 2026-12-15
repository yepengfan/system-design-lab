# SSE containers

## C4 level 2

```mermaid
flowchart TB
    Barista["Barista<br/>[Person]"]
    Customer["Customer<br/>[Person]"]
    subgraph Pickup["Coffee shop pickup [Software system boundary]"]
        StaffPage["Staff counter<br/>[Container: HTML and JavaScript]<br/>Lists orders and submits staff actions"]
        CustomerPage["Customer tracking page<br/>[Container: HTML, JavaScript, EventSource]<br/>Shows one order's status and inspector"]
        App["Pickup application<br/>[Container: Python and aiohttp]<br/>Serves pages, updates orders and streams events"]
        DB[("Orders and event history<br/>[Container: SQLite data store]<br/>Holds order state and per-order events")]
    end
    Barista -->|"Creates and advances orders in a browser"| StaffPage
    Customer -->|"Views pickup progress in a browser"| CustomerPage
    StaffPage -->|"Lists, creates and advances orders<br/>HTTP and JSON"| App
    CustomerPage -->|"Fetches order details and opens stream<br/>HTTP GET"| App
    App -->|"Sends status events for the requested order<br/>HTTP text/event-stream"| CustomerPage
    App -->|"Updates state and history, reads events<br/>SQL via Python sqlite3"| DB
```

The boundary encloses the Lab's logical containers. **Person** identifies a human actor, rectangular **Container** nodes are running applications and the cylinder is a **Container** that stores data. Arrows point from the actor or application that initiates the labelled action, including the streaming response from the app to the tracking page.

The two browser applications are served by the same aiohttp process that handles commands and streams. SQLite is an embedded database with a local file. The wakeup signal is part of the application process. It prompts active handlers to read durable history after an advance commits. See the [local deployment](deployment.md) for how these containers run in Compose and the [interaction sequences](sequences.md) for individual requests.
