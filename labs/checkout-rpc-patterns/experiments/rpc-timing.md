# See when each side can respond

**Question.** For each interaction, at which point can the shopper see a result? Expect one product response, delivery options before all carriers finish, a basket summary only after half-close, and cart updates while the shopper can still send actions.

**Controls.** Run `./lab start grpc` from the repository root, open the URL it prints, and use a single checkout tab. The simulated carrier work takes 0.35, 1.35 and 2.45 seconds in parallel. The promotion is scheduled 0.9 seconds after the first oat milk scan in a live cart. These are configured delays. Measured gateway times include local scheduling and processing. Use the 60-second deadline unless testing deadlines and repeat each run three times.

| Run | What to do | Evidence in the Inspector |
| --- | --- | --- |
| Unary lookup | Look up `1001`, then `9999`. Select the Product row and the second call's final status. | One request and one response followed by `OK`. The unknown barcode has one request, zero response messages and `NOT_FOUND`. |
| Staggered quotes | Request two oat milks and let all carriers finish. Repeat with Cancel after Swift. Repeat again with the 1-second deadline. | Three DeliveryQuote messages at distinct times on the normal run. First response is earlier than completion. The other runs finish with `CANCELLED` or `DEADLINE_EXCEEDED` and can have partial responses. |
| Basket half-close | Start the basket. Scan `1001`, then `1002`. Wait 2 seconds and click **Finish sending**. | Before half-close, two sends with no summary. After half-close, one BasketSummary for 1130 cents and `OK`. |
| Independent cart updates | Start a live cart and scan `1001`. Wait for the promotion, scan `1002`, then remove `1002`. Finish sending. | The first two CartUpdate messages share `action_id: 1` but have different revisions and totals. All four updates can arrive before half-close. The last total is 380 cents. |

For each trial record the commit, deadline, call ID, received message count, **First response**, **Final status time** and terminal status. Click individual messages to inspect their decoded fields and payload lengths. Keep screenshot or test evidence with the run parameters. The [native assertions](../implementations/grpc/tests/test_native.py) check ordering, timing gaps, the absence of an early summary, continued action processing and status codes. The [browser scenarios](../features/checkout.feature) check that shoppers can observe those outcomes and inspect their evidence.

Click **Reset trace** after recording the data, or run `./lab stop grpc` to remove the Lab and its data. All calls use deterministic local inputs. The experiment says when results become visible under these conditions and does not benchmark maximum throughput.
