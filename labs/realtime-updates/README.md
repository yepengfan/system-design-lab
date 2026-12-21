# Realtime Updates

**The server's state changed. How does the client find out?**

Three live pages answer this question with two patterns. Every arrow in the diagrams is a real message between your browser and a small local server.

| Page | What it shows |
| --- | --- |
| `/` | Server Push and Polling side by side, reacting to the same state changes. |
| `/server-push` | [Server Push](../../patterns/server-push/README.md) on its own: how it works, what it costs, and when it fits. |
| `/polling` | [Polling](../../patterns/polling/README.md) on its own, in the same layout. |

## Start

From the repository root, with Docker and Docker Compose available:

```sh
./lab start realtime-updates
```

The comparison opens in your browser, normally at [http://127.0.0.1:8769/](http://127.0.0.1:8769/).

## Try it

| Do this | You will see |
| --- | --- |
| Press **Change state** on the comparison. | The push arrives within milliseconds. The polling client's line turns amber and stays amber until its next request. |
| Move **Ask every** to 0.5 s, then to 10 s, and change the state again. | A short interval shortens the delay and adds requests. A long one does the opposite. |
| Press **Cut the connection**, then **Change state** several times before it returns. | Server Push reconnects, names the last state it saw, and receives every change it missed. Polling gets only the latest state. The changes it never saw stay as hollow dots. |
| Press **Change state** quickly many times. | Server Push sees all of them. Polling sees one per request. |

## How it is measured

All times come from the browser's `performance.now()`. A change is timed when the page sends it, so a delay includes the trip of the click to the server and the container's clock is never used. Requests and their answers take milliseconds here, so the diagram draws them slightly apart to keep them readable.

Browsers slow down timers in background tabs, so keep the page visible while you compare. The state lives in memory, one copy per open page. Pausing or stopping the Lab discards it, and open pages start again when the server returns.

## Stop

```sh
./lab stop realtime-updates
```

## Verify

`./lab verify realtime-updates` checks the claims above in Chromium and saves screenshots and logs under `.reports/`. The [checks](implementations/realtime-updates/tests/pages.test.js) read as a list of those claims. The code to read first is the [server](implementations/realtime-updates/src/server.js), then the [two clients](implementations/realtime-updates/src/public/live.js).
