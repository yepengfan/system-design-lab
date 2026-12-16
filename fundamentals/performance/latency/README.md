# Latency

When a barista marks a coffee order Ready, its customer must see **Ready within five seconds without refreshing**. A second customer whose drink is still being made must see **Preparing throughout those five seconds**. A quick update sent to the wrong page fails the requirement. The [pinned pickup acceptance scenario](https://github.com/yepengfan/system-design-lab/blob/b17179a82ae8689b43b4417b5e4c4b34a6a5b964/labs/realtime-notification/features/pickup.feature) defines these outcomes.

**Prerequisites.** Basic HTTP requests and responses, averages, and multiplication of independent probabilities for the deep dive.

**Learning objectives.** Choose timing boundaries for a user outcome, measure deadline misses even when observations are missing, explain a percentile from sorted data, and choose a design when waiting for many dependencies becomes too expensive.

## Understand

### Choose what starts and stops the clock

Latency is elapsed time between two named events. In a physical coffee queue, if you wait five minutes before a barista starts and the drink takes two minutes to make, your elapsed time is seven minutes. Waiting and service are distinct. Adding a second barista might reduce the queue even if preparation still takes two minutes. In software, waiting can occur in a worker queue, at a connection pool, or while a browser's main thread is busy. Throughput counts work completed per unit of time. A system can serve many orders per minute while some customers wait a long time.

| Measure | Example boundaries | What the number can tell you |
| --- | --- | --- |
| One-way network delay | Send a packet at one endpoint → receive it at the other | Travel in one direction, including transmission and network queuing. Cross-host measurement needs comparable clocks. |
| Round-trip time (RTT) | Send a probe → receive its corresponding reply or acknowledgement | Time for the round trip, with any turnaround included by the probe. Half the RTT estimates one-way delay only under suitable symmetry and negligible turnaround. |
| Time to first byte (TTFB) | For example, browser request start → first byte of the response | Includes server wait and work and network transit within the chosen boundaries. Navigation tools may measure from navigation start and include connection setup and other phases. State the start explicitly. |
| End-to-end latency | Staff click → matching Ready state visible to the customer | Includes the work before the request, on the server, on the notification path, and in the customer browser. Name the observable proxy if timing a DOM mutation instead of pixels. |

An SSE connection's first byte can arrive when the customer subscribes, long before the Ready event exists. Timing connection setup and timing a later event answer different questions. See [W3C Navigation Timing](https://www.w3.org/TR/navigation-timing-2/) for browser timing boundaries.

### Coffee shop timing boundaries over an open SSE connection

```mermaid
sequenceDiagram
    accTitle: Timing a Ready notification over an open SSE connection
    participant Staff as Staff counter
    participant App as Pickup application
    participant DB as Order store
    participant Page as Customer tracking page
    Page->>App: Subscribe by order ID with EventSource
    App-->>Page: Open SSE stream and deliver order history
    Note over Staff: A - staff clicks Mark ready
    Staff->>App: POST advance with the displayed version
    App->>DB: Save Ready and its status event together
    DB-->>App: B - commit complete
    par Respond to staff
        App-->>Staff: C - successful staff response arrives
    and Wake and serve the matching stream
        App->>DB: Read this order's events after the cursor
        DB-->>App: Return Ready event
        App-->>Page: D - EventSource receives Ready
        Note over Page: E - Ready reaches the DOM, then can be painted
    end
```

The staff response and customer delivery may race after the server commits. The response is a sibling of the live delivery path, so C can occur after E. Measure A to the visible update for the product question, B to D to study event delivery, and D to E to study page handling. A signed C-to-E difference describes the ordering of those two observations. The [pinned SSE sequence documentation](https://github.com/yepengfan/system-design-lab/blob/b17179a82ae8689b43b4417b5e4c4b34a6a5b964/labs/realtime-notification/implementations/sse/architecture/sequences.md#staff-advance-and-live-delivery) describes the versioned request, order-scoped history, wakeup and reconnect behavior.

The **critical path** is the longest chain of dependent steps leading to the chosen outcome. Two serial steps of 80 ms and 120 ms take 200 ms. If both start together, both are required, and their durations stay the same, the join waits 120 ms. Add any setup before the fork and merge work after the join. Shared resources can change the step durations when you run steps in parallel. Ask which stage controls the finish before optimizing a stage.

## Measure & Apply

### Observe the deadline at the customer boundary

Start with the [pinned Lab quickstart](https://github.com/yepengfan/system-design-lab/blob/b17179a82ae8689b43b4417b5e4c4b34a6a5b964/labs/realtime-notification/README.md#start-the-lab). For a measurement exercise:

1. Create two new orders, move both to Preparing and open both customer pages. Confirm the correct subscriptions and active status. Record the revision, browser, load, network profile and whether the connections were already open.
2. Arm both observers before clicking. Correlate the action, server commit, SSE event and DOM mutation by order ID and version. For a local browser harness, timestamp the click and matching customer DOM observation on a common clock if possible. An external observer timestamps detection, so include its polling resolution and overhead. A DOM marker measures updated state. Use a browser trace or a recording with known frame resolution if you need evidence of visible paint.
3. Record both order states through the deadline, even if the target order updates early. Track eligible attempts from the action or authoritative commit record using your chosen start boundary. Keep one record per attempt with start, outcome, observed time, and whether observation was complete. Repeat with fresh order IDs. Include reconnects, different load levels and realistic network conditions as separate cohorts. Use the Lab's cleanup instructions after the run.
4. For separate machines, use local monotonic clocks for within-process durations. Cross-machine subtraction needs clock alignment and a skew bound, or a common observer with a known error. Keep ambiguous boundary cases visible. Correlation IDs match events across clocks without synchronizing those clocks.

**Real observation.** An earlier local run reported **31.2 ms from the successful staff response to the Ready DOM observation**. The second order stayed Preparing for the full five-second window. This is one local sample of C to E, with the click, request and commit outside its measured interval and paint outside its DOM endpoint. [PR #8 local verification](https://github.com/yepengfan/system-design-lab/pull/8#issue-7017429361)

Watch for browser background throttling, proxy buffering, instrumentation overhead and warm local connections that mask reconnect or setup cost. Use realistic offered arrivals in load tests. A generator that waits for each response before sending the next can omit work that would otherwise pile up during a stall (coordinated omission). Sampling only received notifications also selects for deliveries that succeed.

### Count successes and misses

For this delivery metric, define an eligible attempt as a successfully accepted Ready transition with a target tracking session enrolled in the measurement at the start. Use the attempt ledger as the denominator. Count the matching Ready seen at or before five seconds as a delivery success. A notification that arrives after the deadline is a miss even if you later learn its latency. A missing notification is a miss when observation was complete through the deadline. Flag telemetry failures separately as unknown, report their count, and treat unknown attempts conservatively as non-good when reporting this SLI. Duplicate messages count once per attempt. Track incorrect delivery to the other order separately as a correctness failure. If the objective covers the entire click-to-visible workflow, instrument all eligible clicks and account for failed staff requests too.

A **hypothetical service level objective (SLO)** is at least 99.9% good deliveries over a rolling 30-day window, using the timing boundary and eligible population defined for that deployment. The service level indicator (SLI) is good attempts divided by all eligible attempts. At 100,000 attempts, this example permits 100 non-good attempts. Compare using raw counts before rounding display percentages. Report sample size and missing observations with the metric. A window with zero attempts has no measured ratio. See Google SRE's [Implementing SLOs](https://sre.google/workbook/implementing-slos/) and [Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/).

### Read the tail from sorted observations

For $N$ observed durations sorted from fastest to slowest, the **nearest-rank** percentile at fraction $q$ (where $0 < q \le 1$) is the observation at one-based rank $\lceil qN \rceil$. Equivalently, take the smallest duration whose cumulative observed fraction is at least $q$. At $N=1{,}000$ the P99 is rank 990. At $N=50$ it is rank 50, so a single observation can change the answer. Ties can put more than 99% of observations at or below P99. Different software may interpolate or approximate with histogram buckets. State the estimator and units, keep full precision until display, and avoid averaging percentiles across shards. Merge the observations or compatible histogram counts first. See [NIST's explanation of order statistics and percentile conventions](https://www.itl.nist.gov/div898/handbook/prc/section2/prc262.htm).

**Synthetic data.** Every one of 1,000 orders eventually updates. With $s$ slow orders, $1{,}000-s$ take 40 ms and $s$ take 6,040 ms. The mean is $[(1{,}000-s)40+s(6{,}040)]/1{,}000 = 40+6s$ ms. Count the fast group to find the fraction within five seconds, then look up rank 990 for P99.

| Slow orders | Mean | Rank 990 (P99) | Within 5 s |
| ---: | ---: | ---: | ---: |
| 0 | 40 ms | 40 ms | 100.0% |
| 10 | 100 ms | 40 ms | 99.0% |
| 11 | 106 ms | 6,040 ms | 98.9% |
| 20 | 160 ms | 6,040 ms | 98.0% |

**Predict, then reproduce.** Starting with 10 slow orders, replace one fast order with a slow one. Predict how much the mean moves and whether the new P99 crosses the deadline. Open the [sorted-orders exercise](latency-orders.html), choose **10 slow**, then **11 slow** and inspect rank 990. Check both endpoints with the slider and reproduce the table on paper or in a spreadsheet by sorting the individual durations and indexing row 990.

### Open the exercises offline

GitHub displays the Markdown and links to the HTML source. Clone the branch or revision containing this chapter, then open the HTML files directly in a browser using **File → Open File**. From the top of an up-to-date clone containing the chapter:

```sh
cd fundamentals/performance/latency
# macOS
open latency-orders.html latency-fanout.html
```

On Windows or Linux, open the same files in that directory with your file manager. The exercises work from local files with JavaScript enabled and use no server, dependencies or remote assets. The tables in this chapter let you work through the same cases without a browser.

## Deep Dive

### Waiting for every store amplifies the tail

Suppose a **hypothetical** chain-wide dashboard starts requests to all $n$ stores simultaneously and returns only after every store replies. Let $T_i$ be store $i$'s reply latency and $d=5$ seconds the fixed deadline. Ignore request dispatch and aggregation overhead. A missing reply can be treated as $T_i=\infty$ for deadline calculations. The dashboard latency is $M=\max_i T_i$.

The cumulative distribution function (CDF) $F_i(t)=P(T_i\le t)$ gives the probability store $i$ has replied by finite time $t$. The dashboard is ready by $t$ precisely when every store is ready by $t$, so its CDF is the joint probability $P(T_1\le t,\ldots,T_n\le t)$. With independent latencies this is $\prod_{i=1}^n F_i(t)$. At $d$ we only need independence of the deadline outcomes. If all store miss probabilities equal $p=P(T_i>d)$, then:

$$
P(M > d) = 1 - P(T_1 \le d,\ldots,T_n \le d) = 1-(1-p)^n.
$$

With 100 stores and $p=1\%$, the dashboard misses approximately **63.40%** of the time. To keep overall misses at or below a target $r$ under these assumptions, solve $(1-p)^n \ge 1-r$ to get $p \le 1-(1-r)^{1/n}$. For $r=1\%$ and $n=100$, the per-store limit is about **0.01005%** (roughly one miss in ten thousand).

If the slow events are **perfectly correlated** and the stores always meet or miss the deadline together, the chance any store misses equals the single-store $p$. Shared network paths, synchronized maintenance, traffic spikes or common dependencies can correlate outcomes. Correlation can change how often any store is late and how many go late together. The perfectly correlated case and independence are two models. In arbitrary dependence, the any-miss probability is bounded below by $\max_i P(T_i>d)$ and above by $\min(1,\sum_i P(T_i>d))$. Estimate the actual joint behavior from aligned groups of requests. A reported store P99 gives neither the joint distribution nor the rest of the marginal curve.

| Stores | Per-store miss probability | Any miss, independent | Any miss, perfectly correlated |
| ---: | ---: | ---: | ---: |
| 1 | 1% | 1.00% | 1.00% |
| 100 | 1% | 63.40% | 1.00% |
| 200 | 5% | 100.00% (rounded up) | 5.00% |
| 200 | 0% | 0.00% | 0.00% |

**Predict, then compare.** At a fixed 1% per store, predict which curve changes as you add stores. Open the [store fan-out exercise](latency-fanout.html), change the number of stores and per-store probability, switch the selected model, and compare the curves. The chart and expected misses per 1,000 queries are model outputs. Even a display of 100.00% can leave a small probability of success. Dean and Barroso explain how scale and variable component response times affect large services and discuss methods including hedged requests. [The Tail at Scale](https://research.google/pubs/the-tail-at-scale/)

## Design Decisions

### Change what the dashboard waits for

Suppose operations needs a quick overview, can tolerate a 30-second-old view for monitoring, and must confirm current data before taking action on a store. That makes foreground latency, freshness and completeness separate requirements.

| Design option | When it helps | Cost or failure mode |
| --- | --- | --- |
| Cache recent responses | Repeated reads can reuse valid results. | Misses still pay the uncached path. TTL, invalidation and stampedes affect freshness and load. |
| Return partial results | The dashboard can show useful data from available stores. | Label missing or stale stores and the coverage denominator. Some totals can mislead when coverage differs. |
| Set a timeout and propagate a deadline | Bound how long the caller waits and cancel work where possible. | A quick timeout still fails an all-store freshness requirement. Budget for aggregation and response transmission. |
| Hedge a delayed read to another replica | Independent replica delays can let the first usable result win. | Additional load can amplify an overload. Budget the hedge, cancel the losing read when possible and check replica freshness. Use operations safe to repeat. |
| Precompute an event-driven materialized view | The foreground reads a prepared projection instead of waiting on every store. | The projection may lag, duplicates and out-of-order events need handling, and replay or repair consumes capacity. |

### Before and after precomputing the dashboard

```mermaid
flowchart TB
    accTitle: Dashboard request fan-out compared with an event-driven materialized view
    subgraph Before["Before - live all-store aggregation"]
        UI1["Dashboard"] --> Fetch["Fetch and join all store replies"]
        Fetch --> Stores1["Store endpoints"]
        Stores1 --> Fetch
    end
    subgraph After["After - asynchronous projection"]
        Stores2["Store changes"] --> Events["Durable event stream"]
        Events --> Project["Apply changes by store and version"]
        Project --> View["Materialized view with per-store freshness"]
        UI2["Dashboard"] --> View
        View --> UI2
    end
```

Previously every foreground query waited for the slowest store. In the proposed design, store changes feed the projection asynchronously, and the foreground query reads the prepared view. For the monitoring dashboard, choose this view, expose a timestamp or watermark per store and flag stores older than 30 seconds or with unknown coverage. Use a targeted live check before an operator takes action on a particular store. Measure response latency, store-to-view lag, and stale or missing store count. Retain versioned events for repair, and test whether replay catches up within the freshness budget after an outage. If decisions require a fresh coherent snapshot of every store, revisit the asynchronous design or surface that no qualifying snapshot is available.

### Follow the principle into the Labs

| Scenario and design concern | Pattern and concrete technology | Solution and experiment |
| --- | --- | --- |
| Coffee pickup (Communication, Reliability) | Server push for change-driven delivery and cursor-based replay after a disconnect, using SSE and EventSource | [Pinned live delivery sequence](https://github.com/yepengfan/system-design-lab/blob/b17179a82ae8689b43b4417b5e4c4b34a6a5b964/labs/realtime-notification/implementations/sse/architecture/sequences.md#staff-advance-and-live-delivery) and [reconnect experiment](https://github.com/yepengfan/system-design-lab/blob/b17179a82ae8689b43b4417b5e4c4b34a6a5b964/labs/realtime-notification/experiments/sse-reconnect.md#try-it-in-the-browser). Fast updates and recovery of missed events have different timing boundaries. |
| Collaborative whiteboard (Concurrency, Consistency) | Transient preview and versioned commit over WebSocket | Measure drag-to-first-peer-preview for responsiveness and drop-to-matching-commit acknowledgement for confirmation. A peer preview can appear while a drag is still in progress, before the commit advances the revision. [PR #9](https://github.com/yepengfan/system-design-lab/pull/9), [pinned whiteboard experiment](https://github.com/yepengfan/system-design-lab/blob/0663cee0a742690b4e8ef7ee84951172708e2aa6/labs/collaborative-whiteboard/experiments/README.md#observe-movement-before-a-commit). |
| Checkout quotes (Communication, Performance) | Incremental delivery via gRPC server streaming | Measure first quote and final status separately. An early quote can be useful while slower carriers are still responding, and transport completion can carry an error even after partial responses. [PR #10](https://github.com/yepengfan/system-design-lab/pull/10), [pinned gRPC timing experiment](https://github.com/yepengfan/system-design-lab/blob/f739f964fa8a1b125b8b0ebe36c70b40265ac8ff/labs/checkout-rpc-patterns/experiments/rpc-timing.md). |

For related questions about growth, use Scalability in the [Fundamentals index](../../README.md). Use Observability for how to collect comparable samples, Availability for what qualifies as a usable result, Consistency for which snapshot readers see, and Cost Efficiency for work spent on retries and hedges.

### Misconceptions and counterexamples

| Claim to test | Counterexample |
| --- | --- |
| Fast average means nearly everyone meets the deadline. | With 20 slow orders the mean is 160 ms and 2% of orders miss five seconds. The mean gives no general deadline pass fraction. |
| A low P99 means every user had a fast outcome. | With 10 slow orders the P99 is 40 ms and the slow orders take 6,040 ms. Missing completions could make a completed-only percentile look better still. |
| A fast backend response guarantees a fast UI. | The staff request can finish before the browser receives the SSE event, and a busy main thread can delay its display further. |
| Parallelizing 100 calls yields single-call P99 for the full result. | At an independent 1% miss probability per store, an all-store join misses the same deadline about 63.40% of the time. |

### Check your understanding

<details>
<summary>Understand · What takes seven minutes, and which part might a second barista change?</summary>

The elapsed time from joining the queue to receiving the drink is five minutes waiting plus two minutes of service. A second barista can reduce the wait without changing the time one drink takes to prepare.

</details>

<details>
<summary>Measure &amp; Apply · Of 100 eligible attempts, 95 respond by five seconds, two respond later and three never respond. What do you report?</summary>

Report 95/100 = 95% good deliveries and five misses, assuming complete observation through the deadline. A completed-only latency distribution has 97 observations. With nearest rank, its P99 is rank 97, the slowest observed delivery. The three missing durations remain unobserved. They are still in the deadline denominator.

</details>

<details>
<summary>Deep Dive · If the deadline finds 95 of 100 stores returned, did the dashboard meet the all-store deadline? What would change with a 95-store quorum?</summary>

The all-store deadline was missed in this trial. A 95-store quorum would meet the reply-count threshold at the 95th arrival, provided dispatch and aggregation fit the remaining time. It would return incomplete data. For independent equal miss probabilities, the number of misses is binomial and the probability of a quorum miss is the probability of more than five store misses. The all-store formula counts any miss. Under arbitrary dependence, measure the observed reply counts per query. One trial cannot estimate that distribution reliably.

</details>

<details>
<summary>Design Decisions · Would a precomputed view be appropriate if an operator must see a store's current status before acting?</summary>

Use the view to find a candidate quickly and revalidate that store with a targeted live query before acting, or have the action itself enforce the required version. If validation is unavailable, surface uncertainty and withhold the action. A fast projection read measures access time. The age and correctness of the data are separate properties.

</details>
