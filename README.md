# system-design-lab

Hands-on experiments for learning system design.

- [Coffee shop pickup notifications](labs/realtime-notification/README.md) uses server-sent events to stream order updates and replay missed events in a local Docker Compose lab.
- [Collaborative whiteboard](labs/collaborative-whiteboard/README.md) uses one WebSocket per participant for live drag previews and confirmed edits that survive a disconnect.
- [Self-checkout](labs/checkout-rpc-patterns/README.md) uses the four gRPC call types for product lookup, delivery quotes, basket totals and a live cart.

## Run a Lab

With Docker and Docker Compose available, use `./lab` for every Lab.

```sh
./lab                 # list the Labs and the URL of any that is running
./lab start sse       # build, start and print the URL
./lab pause sse       # stop and keep the data
./lab resume sse      # continue with the same data
./lab stop sse        # remove the containers, networks and data
./lab verify sse      # run the automated checks in a separate environment
```

Replace `sse` with another name from the list. Labs can run side by side. If a Lab's default port is busy, `./lab` picks a free one and says so. Set `LAB_PORT` to choose the port yourself. If your default Docker context is inactive, select a running one with `DOCKER_CONTEXT`.

## Reference

Read the [System Design Lab v1 draft specification](docs/system-design-lab-spec-v1.md).

The [Validate workflow](.github/workflows/validate.yml) lints GitHub Actions, checks the demos and Lab implementations it discovers, and uploads Lab reports. Run a Lab's checks locally with `./lab verify <name>`.
