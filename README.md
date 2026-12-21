# system-design-lab

Hands-on experiments for learning system design.

- [Realtime Updates](labs/realtime-updates/README.md) compares Server Push and Polling in live diagrams, with a page that explains each pattern on its own. Start here.
- [Coffee shop pickup notifications](labs/realtime-notification/README.md) tells customers when their order is ready in two ways, Server Push over server-sent events and Polling, so you can compare them side by side.
- [Collaborative whiteboard](labs/collaborative-whiteboard/README.md) uses one WebSocket per participant for live drag previews and confirmed edits that survive a disconnect.
- [Self-checkout](labs/checkout-rpc-patterns/README.md) uses the four gRPC call types for product lookup, delivery quotes, basket totals and a live cart.

## Run a Lab

With Docker and Docker Compose available, use `./lab` for every Lab.

```sh
./lab                 # list the Labs and the URL of any that is running
./lab start sse       # build, start and open the page
./lab pause sse       # stop and keep the data
./lab resume sse      # continue with the same data
./lab stop sse        # remove the containers, networks and data
./lab verify sse      # run the automated checks in a separate environment
```

When you run `./lab start` in a local terminal, it prints the Lab's URL and opens it in your default browser. Replace `sse` with another name from the list. Labs can run side by side. If a Lab's default port is busy, `./lab` picks a free one and says so. Set `LAB_PORT` to choose the port yourself. If your default Docker context is inactive, select a running one with `DOCKER_CONTEXT`.

## Patterns

- [Server Push](patterns/server-push/README.md) sends each update on a channel the client keeps open.
- [Polling](patterns/polling/README.md) finds each update by asking at a set interval.

## Reference

Read the [System Design Lab v1 draft specification](docs/system-design-lab-spec-v1.md).

The [Validate workflow](.github/workflows/validate.yml) lints GitHub Actions, checks the demos and Lab implementations it discovers, and uploads Lab reports. Run a Lab's checks locally with `./lab verify <name>`.
