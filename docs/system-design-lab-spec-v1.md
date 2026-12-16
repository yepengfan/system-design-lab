# System Design Lab v1 Specification Draft

Each Lab answers one design question. After reading the Lab and running its experiments, learners should be able to explain how a business operation flows through the system, what evidence verifies the key mechanisms, and what conditions would change their technical choice.

The independent [Fundamentals reading path](../fundamentals/README.md) explains the principles behind those choices. [Latency](../fundamentals/performance/latency/README.md) is the pilot chapter.

## Agreed conventions

| Area | Convention |
| --- | --- |
| Organization | Each Lab addresses one design question and uses a concrete business scenario to explain its constraints. One locally runnable implementation with a reproducible experiment is enough to deliver a Lab. Add implementations when the question calls for them. |
| Learning path | Start with the business use case, design question, and constraints. Explain the architectural design patterns, map them to concrete implementations, then test a prediction in an experiment and examine the evidence. |
| Business rules | By default, implementations use a Lab-local library for shared business rules. Each implementation runs in its own process, owns its transport, and keeps its runtime state isolated. |
| Acceptance | All implementations of a Lab share a core set of Gherkin scenarios. CI runs that set against every implementation. |
| Experiments | Document the steps, expected observations, and cleanup. Verify key mechanisms with separate automated assertions. |
| Visual technical inspector | Every Lab provides a built-in visual inspector accessible in the running Lab. Learners can trace a business operation through the mechanism and see its result without opening browser DevTools. |
| Local environment | Containerize the entire environment. Start one implementation by default and support running multiple implementations side by side with separate ports and data. Shutdown clears experiment data by default. Pause and resume preserve progress. |
| AWS | Introduce CDK when the question involves cloud capabilities or scale. Deploy and destroy manually, then check for leftover resources. |
| Language | Use English throughout the repository. |

The following sections show how to apply these conventions. The sample operations and thresholds illustrate how a Lab can document its own requirements.

## 1. Start with the question

The first screen of each Lab README should answer four questions.

1. Who runs into what problem, and under what conditions? How can you tell that it has been solved?
2. What technical choice are you making? Which constraint is most likely to change the answer?
3. Which patterns address the constraints? How do you start the default implementation, perform a real operation, and see the result?
4. How do you pause, resume, or fully clean up the experiment?

Near the top of the Lab README, link the learning path in reading order using English link text and paths relative to the README. Lead with the use case and constraints in the README and link to the shared system context and patterns. Then link to each implementation's notes, container view, and sequence and deployment views where applicable. Finish with the experiment steps, acceptance scenarios, and instructions for finding the evidence in the running inspector.

**To decide what belongs in one Lab**, try reusing the same business acceptance scenarios. A polling implementation of the coffee shop notifications belongs in the same Lab because customers see the same outcome. If two baristas try to claim the same order and only one may succeed, that is a separate concurrency control Lab. Both Labs can use the coffee shop setting.

### Explain the patterns before the implementation

In `architecture/patterns.md`, describe each pattern's recurring problem and the forces that shape the choice, such as latency, isolation, recovery, or cost. Name the participants, responsibilities, and interactions in technology-independent terms. Explain why the pattern fits the Lab, what trade-offs it introduces, where it fails, and which alternative you would choose if a constraint changed.

A pattern describes how responsibilities and interactions solve a recurring problem. A protocol defines the rules for exchanging messages. A library supplies code the application calls, and a framework supplies structure and lifecycle for application code. One pattern can use several technologies, and one solution can combine several patterns. For example, a replay cursor can travel in an SSE reconnect header or in a WebSocket message.

For each pattern, name the implementation that uses it and trace the relevant interactions to named Gherkin scenarios, experiment steps, and signals the running inspector actually shows. Let learners predict what they will observe and check a trade-off. Label alternatives as candidates and identify the condition that would make each worth trying. The pattern layer lives in the Lab documentation. The runtime still follows the implementation's own boundaries.

| Use case and constraint | Patterns and concrete solution | Experiment and evidence | Alternative and when to consider it |
| --- | --- | --- | --- |
| Notify each customer promptly and catch them up after a brief outage. | Server push with replay over SSE. The publisher keeps order-scoped history and the subscriber resumes from its last event ID. Replay depends on retaining that history, and every open tab holds a connection. | Interrupt the stream and change the order twice. The inspector shows **Reconnecting**, then event IDs 2 and 3 with their statuses and receive times. The mechanism assertion separately checks the `Last-Event-ID` header. | Periodic polling if a looser freshness target and seeing only the latest state are acceptable. |
| Keep room collaboration responsive and preserve confirmed edits. | Authoritative state and room-scoped broadcast over WebSocket. The server forwards disposable previews, orders and persists commits, and acknowledges them. | Drag a note and drop it. Compare outbound preview and commit frames with inbound board updates and acknowledgements. Drop an acknowledgement, then compare the reconnect snapshot revision with the duplicate acknowledgement. | An offline-capable design with conflict resolution if people must keep editing during a disconnect. |
| Check out while requests and results become available at different times. | Request/response and streaming interactions via gRPC. Unary calls look up products, server streaming delivers quotes, client streaming collects scans, and bidirectional streaming updates a live cart. | Leave the basket request stream open, then finish sending. Compare the outgoing items and sole summary. In the live cart, compare the action ID and revisions for updates received before finishing. | A unary batch if inputs can be buffered and a single result at completion is sufficient. |

## 2. Directory layout and architecture views

```text
labs/
  realtime-notification/
    README.md                     Design question, constraints, quickstart, conclusions
    architecture/
      context.md                  Shared C4 L1 System Context
      patterns.md                 Design patterns, trade-offs, and evidence to check
    features/                     Business scenarios shared by all implementations
    acceptance/                   Step definitions, test data, and required adapters
    shared/                       Lab-local library for reusable business rules
    implementations/
      sse/
        README.md                 Implementation notes and key code entry points
        architecture/
          container.md            C4 L2 Container view for this solution
          sequences.md            Important interactions and failure recovery
          deployment.md           Deployment view when topology is under test
        compose.yaml              Application and dependencies
        Dockerfile                Application image with the shared library
        src/
        tests/                    Implementation tests and key mechanism assertions
    experiments/                  Manual experiments, observation methods, repeatable inputs
    infra/                        CDK application, added as needed
```

Each implementation imports or packages `shared/` and runs its rules in its own process. In the coffee shop Lab, SSE and polling use the same code to transition an order from `Preparing` to `Ready`. Each implementation owns its notification transport and keeps its orders and other runtime state in its own environment.

When building from source with an implementation's Compose file, use the Lab root as the build context so the image can include `shared/`. In `implementations/sse/compose.yaml`, set `context` to `../..` and `dockerfile` to `implementations/sse/Dockerfile` relative to that context.

If the Lab adds polling, use `implementations/polling/` and reuse the existing Gherkin scenarios. Run them separately against SSE and polling with identical test inputs and independent orders created in each environment. Adapters connect to each implementation, perform operations, and read the results. The shared scenarios define the expected outcomes. Make each Lab independently runnable first. Extract shared tools once several Labs need the same functionality.

### Describe the system and each solution

Keep one C4 L1 System Context view in the Lab's `architecture/context.md`. Show the actors, the system in scope, and any external systems, with relationships that say what each actor or system does. Use one C4 L2 Container view per solution in `implementations/<id>/architecture/container.md`. Draw the system boundary, show its real applications and data stores, and label their responsibilities, actual technologies, and directed relationships and protocols. C4 containers represent logical applications and data stores. For example, browser code and an embedded database can appear alongside the server even when a single Compose service delivers the solution.

Use Markdown with GitHub-renderable Mermaid flowcharts, explicit C4 types and scope or boundaries, and a legend explaining the notation. Other C4 notation is suitable if the diagram renders on GitHub. Give every diagram a visible title, either in a descriptive Markdown heading immediately above it or in the rendered diagram itself. Include an accessible label, such as Mermaid's `accTitle`, so assistive technology can identify the diagram. Add C4 L3 Component views where they explain a design decision or mechanism. C4 L4 Code views are optional. Update the affected architecture views and patterns in the same PR as changes to architecture, protocol, or behavior.

For cloud or infrastructure topology experiments, including AWS, load balancing, and multi-instance deployments, put the deployment view for each solution under test in `implementations/<id>/architecture/deployment.md`. A simple local deployment view that explains how to run the solution may go in `container.md` when topology is outside the experiment's design question. Running two local copies for routine lifecycle and isolation verification can be documented this way.

#### C4 L1 System Context for Coffee shop pickup

```mermaid
flowchart LR
    accTitle: C4 L1 System Context for Coffee shop pickup
    Barista["[Person] Barista"] -->|Advances orders| Pickup
    Customer["[Person] Customer"] -->|Tracks their order| Pickup
    subgraph Scope["System in scope"]
        Pickup["[Software System] Coffee shop pickup"]
    end
```

In this L1 view, rectangles show the C4 type and name, the enclosure marks the system in scope, and arrows show who uses it and why.

#### C4 L2 Container view for Coffee shop pickup over SSE

```mermaid
flowchart BT
    accTitle: C4 L2 Container view for Coffee shop pickup over SSE
    Barista["[Person] Barista"] -->|Uses| Staff
    Customer["[Person] Customer"] -->|Uses| Tracking
    subgraph Pickup["Coffee shop pickup system"]
        Staff["[Container] Staff page<br/>JavaScript<br/>Advances orders"]
        Tracking["[Container] Customer page<br/>JavaScript<br/>Shows status and inspector"]
        App["[Container] Pickup app<br/>Python and aiohttp<br/>Manages orders and streams"]
        DB[("[Container: Data Store] Order store<br/>SQLite<br/>Saves orders and event history")]
        Staff -->|"Advances order<br/>HTTP and JSON"| App
        Tracking -->|"Subscribes by order<br/>HTTP and EventSource"| App
        App -->|"Streams order events<br/>SSE over HTTP"| Tracking
        App -->|"Reads and writes orders and events<br/>SQL"| DB
    end
```

In this L2 view, rectangles represent people and applications, the cylinder represents a data store, and the enclosure groups the applications and data store within the system. Arrows identify the direction and purpose of each relationship and name the protocol or interface where applicable.

For any solution with communicating participants, add `implementations/<id>/architecture/sequences.md` with Mermaid `sequenceDiagram` blocks for the important interactions. Cover the happy paths and meaningful failures and recovery. Name participants consistently with the C4 views. Trace each flow to real feature and scenario names, the corresponding experiment steps, and the evidence visible in the inspector.

#### Pickup status delivery and replay after reconnect

```mermaid
sequenceDiagram
    accTitle: Pickup status delivery and replay after reconnect
    participant Staff as Staff page
    participant DB as Order store
    participant App as Pickup app
    participant Customer as Customer page
    Customer->>App: Open order stream<br/>(HTTP)
    App->>DB: Read order history
    App-->>Customer: SSE event 1 (Received)
    alt Stream stays connected
        Staff->>App: Advance order<br/>(HTTP and JSON)
        App->>DB: Commit order and<br/>event together
        App-->>Customer: Stream the next status event
    else Stream drops before the next event
        Note over Customer: Inspector shows Reconnecting
        Staff->>App: Start preparing, then mark ready
        App->>DB: Commit each change<br/>with its event
        Customer->>App: Reconnect with<br/>Last-Event-ID 1
        App->>DB: Read this order's<br/>events after ID 1
        App-->>Customer: SSE event 2 (Preparing)<br/>then event 3 (Ready)
        Note over App,Customer: Inspector shows Live updates<br/>and both event IDs
    end
```

The connected path illustrates delivery to the target order in `Pickup notifications`, whose scenario `Only the customer whose drink is ready gets notified` also checks that the second customer stays on `Preparing`. The reconnect path maps to the `Server-Sent Events recovery` feature and `The original EventSource replays every missed order event` scenario. Follow the fault, state change, and recovery steps below to compare the reconnect request with what the customer page receives.

## 3. Business acceptance and mechanism verification

**Business scenarios** describe outcomes that users can observe. The example below assumes the coffee shop can tolerate a five-second notification delay. The threshold illustrates how to write a testable requirement. Each Lab sets its own threshold based on its business constraints.

```gherkin
Feature: Pickup notifications
  Scenario: Only the customer whose drink is ready gets notified
    Given customers are viewing orders 101 and 102 in separate browsers
    And both orders are being prepared
    When the barista marks order 101 as ready
    Then within 5 seconds customer 101 sees "Ready" without refreshing
    And customer 102 sees "Preparing" throughout those 5 seconds
```

Start timing when the barista's operation succeeds and record status changes on both pages. Even if order 101 updates quickly, observe order 102 for the full window to catch brief incorrect notifications. Create fresh orders for each run. The example numbers can be test aliases.

**Mechanism experiments** answer questions that business acceptance alone cannot settle. For example, if a customer sees the correct final state after a disconnect, were all missed events replayed?

| Step | Action | Expected evidence |
| --- | --- | --- |
| Set up | The customer subscribes to the order and receives event 1. | Record the event ID and the initial connection. |
| Inject a fault | At the network level, actively terminate the customer's established event stream (for example, reset its connection) and block subsequent connection attempts without returning an HTTP response. Keep the page open and leave the original `EventSource` active. | The original `EventSource` fires an `error` event with its `readyState` set to `CONNECTING`. The server can still accept the barista's operations. |
| Change state | The barista triggers events 2 and 3. | The server has stored both events and the customer has yet to receive them. |
| Recover | Restore network access for the customer's event stream and let the original `EventSource` reconnect automatically. | The reconnect request carries `Last-Event-ID: 1`, followed by delivery of events 2 and 3 in order. |
| Clean up | Remove the fault and shut down the test environment. | Normal network connectivity is restored and test data is deleted. |

Start changing the order only after observing the `error` event and confirming that the original `EventSource` is in `CONNECTING`. Automated assertions check both the reconnect request and the sequence of received events. An implementation that updates only the final state may pass business acceptance. This replay experiment reveals the difference. If the business requires every change to be traceable, add that requirement to the shared scenarios so every implementation must satisfy it.

**Visual technical inspector.** Show observations from the current run with timing, enough context to link them to the learner's operation, and the details needed to explain the result. In the experiment instructions, say how to open the inspector, what action to take, and what evidence to expect.

For example, an SSE inspector could show connection state, event IDs, and which events replay after a reconnect. A WebSocket inspector could show message directions and payloads. A gRPC inspector could show the method, status, and latency. In a concurrency Lab, the inspector could show which operation acquired a lock, how long another operation waited, and its outcome. Choose the details, layout, and tooling that fit the mechanism.

## 4. Local operations

Start with Docker Compose. Run the application, its dependencies, and the acceptance tools in containers. Each Lab should provide complete commands that readers can copy and run. The table defines what each operation does. Compose commands can provide the interface directly.

| Operation | Expected result |
| --- | --- |
| Start | Bring up the selected implementation and all its dependencies in one operation, wait for the services to become ready, and show how to access them. Use the default named in the README if no implementation is selected. |
| Start side by side | Give each implementation its own Compose project name, host ports, networks, and volumes. If a port conflicts, offer an alternative and leave running environments intact. |
| Pause and resume | Stop services while preserving experiment state so work can continue after restart. Store business progress that must survive process restarts in storage dedicated to the experiment. Clients reconnect according to their protocol. |
| Shut down | Remove the selected environment's containers, networks, and experiment volumes in one operation. Repeating shutdown is safe. Keep existing reports and other running environments. |
| Verify | Create a separate clean environment, run the acceptance tests and mechanism assertions, and export the results. Clean up the resources for that run whether it passes or fails. |

Use Compose `stop` and `start` to preserve containers and volumes. To shut down, target the project by name and run `down --volumes --remove-orphans`. Keep experiment data in project-specific volumes. Data in bind-mounted host directories or external volumes needs separate cleanup.

**Lifecycle acceptance.** Start SSE and polling side by side. Create an order in SSE and confirm that it is absent from the polling environment. Pause and resume SSE and check that the order is still there. Shut down and recreate SSE, then confirm the order is gone and polling still works. If there is only one implementation, test isolation between two independent instances of it.

## 5. Verification and technical trade-offs

CI reports results separately for each Lab and implementation. Use the same verification entry point locally and in CI. Run verification for every implementation of a Lab when a shared scenario or its `shared/` library changes. Cover every affected Lab when shared verification tools change. Running zero scenarios, encountering undefined steps, skipping core scenarios, or failing an assertion should fail the corresponding verification. Failure reports should retain the scenario, implementation, actual result, and relevant logs.

Each experiment record should include at least the following.

| Item | Real-time notification example |
| --- | --- |
| Question and prediction | With server push, each idle subscriber keeps a connection open. Predict how connection count and memory change as you add idle subscribers. Compare with periodic polling as a candidate when its freshness is sufficient. |
| Controls | Use the same subscriber count, event schedule, observation window, resource limits, and network conditions. Record the polling and heartbeat intervals. |
| Metrics | Time from a successful barista operation to the customer's page update, request count, active connections, bytes transferred, and missed notifications. |
| Evidence | Save the version, run parameters, sample size, observation logs, and measurements. Distinguish measurements, calculations, and hypotheses that still need testing. |
| Conclusion | Under what latency requirements and load would you choose this approach? What change in conditions would make you reconsider? |

A single implementation can support a meaningful experiment. For example, hold the order event rate constant, gradually add idle subscribers, and measure how connection count and memory usage change. Once a second implementation is available, run each implementation with the same inputs. Run them side by side to observe interactions. Run performance comparisons separately to reduce resource contention.

## 6. Optional AWS experiments

Start with a question that requires a cloud environment. For example, can the client recover missed events if the load balancer sends the reconnect request to a different instance? In the solution's `architecture/deployment.md`, map the logical containers to the deployed instances and data stores and show how traffic reaches them. Use the view to explain which state is shared and which state belongs to one instance. Define the experiment resources with CDK and list the target account, region, shared dependencies, billable resources, and expected run time.

1. Review the changes and deploy manually. Record the stack name, resource identifiers, and access endpoints.
2. Run the relevant business acceptance tests and cloud experiments and save the evidence. Explain how the local and AWS topologies differ.
3. Destroy the experiment stack manually and check its status. Use the resource inventory to identify anything still incurring charges or retained by policy. Record what remains, why, and how to clean it up. List shared dependencies separately.

## 7. New Lab completion checklist

- [ ] The Lab poses one clear design question with concrete roles, constraints, and observable success criteria.
- [ ] The Lab README prominently links the learning path in reading order with English relative links. The shared pattern documentation explains the recurring problem, forces, participants, interactions, fit, trade-offs, failure boundaries, and when to choose an alternative before introducing concrete implementations.
- [ ] The Lab has one shared C4 L1 System Context view and a C4 L2 Container view for each solution. Communicating solutions show key successful and failed or recovering interactions in sequence diagrams. Each solution used in a cloud or topology experiment includes `implementations/<id>/architecture/deployment.md`. Each diagram renders legibly on GitHub and has a visible title and an accessible label. The affected diagrams and patterns reflect the current architecture, protocol, and behavior.
- [ ] At least one complete implementation starts locally with one command. It can pause, resume, shut down, and restart with no existing data.
- [ ] Every implementation runs and passes the same core Gherkin scenarios in CI.
- [ ] A reader can trace a real operation from the pattern and solution views to the key code, named Gherkin scenarios, experiment steps, and actual inspector signals, and explain where state is stored and how the system recovers from a failure.
- [ ] At least one reproducible experiment specifies inputs, steps, expected observations, and cleanup. Automated assertions verify the key mechanisms.
- [ ] In the running Lab, a reader can open the built-in visual inspector, perform a documented business operation, and match the actual observations to the expected evidence. The observations show when it happened, connect it to the relevant mechanism, and show the result without browser DevTools.
- [ ] The technical trade-offs are grounded in the experiment results and identify where the conclusions apply and what still needs testing.
- [ ] Any AWS experiment includes steps to deploy and destroy the CDK stack manually and check for leftover resources.

## Fundamentals

Organize the index by design concern: Performance, Scalability, Reliability, Availability, Consistency, Durability, Concurrency, Communication, Security, Observability, Cost Efficiency, Maintainability and Operability. Give each concept one canonical article under its main concern, and cross-link from other concerns when relevant. Create a topic directory when it has content.

Name the scenario and the decision it motivates, explain which principle makes a pattern fit, and link to the pattern, technologies, solutions and experiments that let the reader follow the decision into practice. Link to concrete observations where the Lab records them. Use stable revision links to a Lab that is still under review. A pattern may also have a standalone experiment. Existing Labs can add cross-links as they evolve and continue to use their current locations and shared acceptance contracts. Readers can complete a standalone chapter or offline model without running any Lab infrastructure.

| Reading stage | What the article should teach |
| --- | --- |
| Understand | State prerequisites and learning objectives. Motivate the concept with a realistic requirement. Define the terms and the boundaries, build intuition, and explain the mechanism with a visualization when it clarifies the idea. |
| Measure & Apply | Show how to measure the outcome or assess it qualitatively. Name the inputs, units, boundaries, representative conditions and sources of bias. Ask the reader to make a prediction before checking it. Include an interactive model or runnable experiment when manipulation or real observation adds understanding. |
| Deep Dive | Explain where the model applies. Where math helps, define variables and assumptions, derive the result, and show limits or counterexamples. Link to reputable primary or authoritative references for further study. |
| Design Decisions | Work through a realistic decision with alternatives, trade-offs and evidence that would change the choice. Address misconceptions with counterexamples, link related knowledge, and include tiered self-assessment with collapsible answer explanations. |

A chapter is ready when a reader can explain the mechanism, reproduce the example or assessment, and defend a decision under stated conditions. Label real observations with their source and scope, synthetic data with its construction, and model outputs with their assumptions. Give visuals a descriptive heading or caption and a text equivalent for the important information. Check links, render the diagrams and math, and verify interactive controls and calculations. For local browser exercises, document how to open them from a clone and make their core information available in text.
