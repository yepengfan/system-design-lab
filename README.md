# system-design-lab

Hands-on experiments for learning system design.

- [Coffee shop pickup notifications](labs/realtime-notification/README.md) uses server-sent events to stream order updates and replay missed events in a local Docker Compose lab.

Read the [System Design Lab v1 draft specification](docs/system-design-lab-spec-v1.md).

The [Validate workflow](.github/workflows/validate.yml) lints GitHub Actions and checks the demos it discovers. The coffee shop lab runs locally with `./labs/realtime-notification/verify sse`. GitHub discovery for this lab is pending.
