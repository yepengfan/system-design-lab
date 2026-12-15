# System Design Lab v1 Specification Draft

Each Lab answers one design question. After reading the Lab and running its experiments, learners should be able to explain how a business operation flows through the system, what evidence verifies the key mechanisms, and what conditions would change their technical choice.

## Agreed conventions

| Area | Convention |
| --- | --- |
| Organization | Each Lab addresses one design question and uses a concrete business scenario to explain its constraints. One locally runnable implementation with a reproducible experiment is enough to deliver a Lab. Add implementations when the question calls for them. |
| Business rules | By default, implementations use a Lab-local library for shared business rules. Each implementation runs in its own process, owns its transport, and keeps its runtime state isolated. |
| Acceptance | All implementations of a Lab share a core set of Gherkin scenarios. CI runs that set against every implementation. |
| Experiments | Document the steps, expected observations, and cleanup. Verify key mechanisms with separate automated assertions. |
| Visual technical inspector | Every Lab provides a built-in visual inspector accessible in the running Lab. Learners can trace a business operation through the mechanism and see its result without opening browser DevTools. |
| Local environment | Containerize the entire environment. Start one implementation by default and support running multiple implementations side by side with separate ports and data. Shutdown clears experiment data by default. Pause and resume preserve progress. |
| AWS | Introduce CDK when the question involves cloud capabilities or scale. Deploy and destroy manually, then check for leftover resources. |
| Language | Use English throughout the repository. |

The following sections propose how to apply these conventions. The directory names, operations, and example thresholds are for review and have yet to be implemented.

## 1. Start with the question

The first screen of each Lab README should answer four questions.

1. Who runs into what problem, and under what conditions? How can you tell that it has been solved?
2. What technical choice are you making? Which constraint is most likely to change the answer?
3. How do you start the default implementation, perform a real operation, and see the result?
4. How do you pause, resume, or fully clean up the experiment?

**To decide what belongs in one Lab**, try reusing the same business acceptance scenarios. A polling implementation of the coffee shop notifications belongs in the same Lab because customers see the same outcome. If two baristas try to claim the same order and only one may succeed, that is a separate concurrency control Lab. Both Labs can use the coffee shop setting.

## 2. Proposed directory layout

```text
labs/
  realtime-notification/
    README.md                     Design question, constraints, quickstart, conclusions
    features/                     Business scenarios shared by all implementations
    acceptance/                   Step definitions, test data, and required adapters
    shared/                       Lab-local library for reusable business rules
    implementations/
      sse/
        README.md                 Request flow, key code entry points, failure boundaries
        compose.yaml              Application and dependencies
        Dockerfile                Application image with the shared library
        src/
        tests/                    Implementation tests and key mechanism assertions
    experiments/                  Manual experiments, observation methods, repeatable inputs
    infra/                        CDK application, added as needed
```

Each implementation imports or packages `shared/` and runs its rules in its own process. In the coffee shop Lab, SSE and polling use the same code to transition an order from `Preparing` to `Ready`. Each implementation owns its notification transport and keeps its orders and other runtime state in its own environment.

When building from source with an implementation's Compose file, use the Lab root as the build context so the image can include `shared/`. In `implementations/sse/compose.yaml`, set `context` to `../..` and `dockerfile` to `implementations/sse/Dockerfile` relative to that context.

Add `implementations/polling/` for a polling implementation and reuse the existing Gherkin scenarios. Run them separately against SSE and polling with identical test inputs and independent orders created in each environment. Adapters connect to each implementation, perform operations, and read the results. The shared scenarios define the expected outcomes. Make each Lab independently runnable first. Extract shared tools once several Labs need the same functionality.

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
| Question and prediction | When orders change infrequently, what resources do persistent connections and periodic polling each require? |
| Controls | Use the same subscriber count, event schedule, observation window, resource limits, and network conditions. Record the polling and heartbeat intervals. |
| Metrics | Time from a successful barista operation to the customer's page update, request count, active connections, bytes transferred, and missed notifications. |
| Evidence | Save the version, run parameters, sample size, observation logs, and measurements. Distinguish measurements, calculations, and hypotheses that still need testing. |
| Conclusion | Under what latency requirements and load would you choose this approach? What change in conditions would make you reconsider? |

A single implementation can support a meaningful experiment. For example, hold the order event rate constant, gradually add idle subscribers, and measure how connection count and memory usage change. Once a second implementation is available, run each implementation with the same inputs. Run them side by side to observe interactions. Run performance comparisons separately to reduce resource contention.

## 6. Optional AWS experiments

Start with a question that requires a cloud environment. For example, can the client recover missed events if the load balancer sends the reconnect request to a different instance? Define the experiment resources with CDK and list the target account, region, shared dependencies, billable resources, and expected run time.

1. Review the changes and deploy manually. Record the stack name, resource identifiers, and access endpoints.
2. Run the relevant business acceptance tests and cloud experiments and save the evidence. Explain how the local and AWS topologies differ.
3. Destroy the experiment stack manually and check its status. Use the resource inventory to identify anything still incurring charges or retained by policy. Record what remains, why, and how to clean it up. List shared dependencies separately.

## 7. New Lab completion checklist

- [ ] The Lab poses one clear design question with concrete roles, constraints, and observable success criteria.
- [ ] At least one complete implementation starts locally with one command. It can pause, resume, shut down, and restart with no existing data.
- [ ] Every implementation runs and passes the same core Gherkin scenarios in CI.
- [ ] A reader can trace a real operation through the key code and explain where state is stored and how the system recovers from a failure.
- [ ] At least one reproducible experiment specifies inputs, steps, expected observations, and cleanup. Automated assertions verify the key mechanisms.
- [ ] In the running Lab, a reader can open the built-in visual inspector, perform a documented business operation, and match the actual observations to the expected evidence. The observations show when it happened, connect it to the relevant mechanism, and show the result without browser DevTools.
- [ ] The technical trade-offs are grounded in the experiment results and identify where the conclusions apply and what still needs testing.
- [ ] Any AWS experiment includes steps to deploy and destroy the CDK stack manually and check for leftover resources.
