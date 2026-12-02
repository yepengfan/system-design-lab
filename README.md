# System Design Lab

A library of runnable examples for learning how to design and build systems. Each demo pairs a working service with an explanation of the problem, the architecture, and its trade-offs.

## Catalog

| Topic | Demo | Availability |
| --- | --- | --- |
| Networking | [Server-Sent Events](networking/sse/README.md) | Local demo available. AWS deployment planned. |
| Networking | WebSocket | Planned |
| Networking | gRPC | Planned |

## Add a demo

1. Create a `<topic>/<demo>/` directory. Use the SSE demo as a reference.
2. Put the service, tests, and locked dependencies in `service/`. Add a `docker-compose.yml` so the demo runs locally from its own directory.
3. Write a README covering the architecture, trade-offs, failure modes, costs, and steps to run, test, deploy, and destroy the demo.
4. Put any AWS deployment code in the demo's own `infra/` CDK app. Give the demo an independent stack it can deploy and destroy on its own. Read DNS and certificate metadata from the foundation's SSM parameters.
5. Add the demo to the catalog.

Each demo owns its code, dependencies, and tooling. Keep everything needed to work on it within its directory.

The [Validate workflow](.github/workflows/validate.yml) lints GitHub Actions and checks each demo independently on pull requests and pushes to `main`.
