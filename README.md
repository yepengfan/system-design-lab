# system-design-lab

A monorepo of hands-on system design demos built with Python services and deployed to AWS with AWS CDK (TypeScript). Each demo runs locally with Docker Compose first, then deploys as its own independent CDK stack so it can be spun up on demand and torn down immediately after learning.

## Repository Layout

Demos are organized by system design topic so new topics can be added without restructuring existing stacks:

```text
system-design-lab/
├── bin/
│   └── infrastructure.ts           # CDK app entrypoint
├── config/
│   ├── lab.json                    # Non-secret lab config (domain, SSM parameter paths, prefixes)
│   └── empty-template.json         # Empty baseline for offline diffs
├── infra/
│   ├── config.ts                   # Zod schemas, IPv4 allowedCidr validation, env resolution
│   ├── foundation-params.ts        # Deploy-time SSM Parameter Store resolution
│   ├── lab-base-stack.ts           # Shared VPC (public subnets, no NAT) + ECS Cluster
│   ├── constructs/
│   │   └── fargate-alb-demo.ts     # Reusable ALB + ARM64 Fargate construct (HTTP/SSE/WS/gRPC)
│   └── stacks/                     # Independent per-demo CDK stacks (added per demo)
├── test/                           # Vitest unit and CDK template assertion tests
├── networking/                     # Topic: networking demos (gRPC, SSE, WebSocket)
│   ├── grpc/
│   ├── sse/
│   └── websocket/
└── <future-topic>/                 # Future topics: caching/, messaging/, database/, load-balancing/
```

## Shared AWS Architecture

### Prerequisite: `infra-foundation`

Demo stacks read shared DNS and TLS values from AWS Systems Manager Parameter Store **at deploy time** (using `AWS::SSM::Parameter::Value<String>`, never synth-time `cdk.context.json` lookups):

- `/foundation/hosted-zone-id`
- `/foundation/hosted-zone-name`
- `/foundation/wildcard-cert-arn`

### Shared Base Stack (`LabBaseStack`)

`LabBaseStack` provisions only idle-free shared infrastructure:

- **VPC**: 2 Availability Zones, public subnets only, **0 NAT Gateways** ($0/month idle). Subnets resolve real AZs at deploy time via `Fn::GetAZs` without synth-time context lookups.
- **ECS Cluster**: Shared Fargate cluster (`system-design-lab`) with Container Insights disabled ($0/month idle).

### Reusable Demo Construct (`FargateAlbDemo`)

Every demo stack composes `FargateAlbDemo`, which enforces consistent security and cost defaults:

- **Strict IPv4 ingress**: `allowedCidr` context (`-c allowedCidr=<your-ip>/32`) is required on every deployable synth. `0.0.0.0/0`, any `/0` prefix, and non-IPv4 values are rejected.
- **Isolated task networking**: Fargate tasks run on **ARM64** with `desiredCount: 1` and `assignPublicIp: true` (no NAT Gateway needed), and their security groups accept ingress only from their ALB security group (plus explicitly declared peer services).
- **Flexible listener and protocol support**:
  - Single-service HTTP/SSE/WebSocket demos expose one HTTPS listener on `443` with a configurable `idleTimeoutSeconds` (set higher than keepalive/heartbeat intervals).
  - Multi-service gRPC demos expose multiple HTTPS listeners on one shared ALB (for example `443` for Order and `8443` for Inventory, allowing independent gRPC Server Reflection on both services), gRPC target groups (`ProtocolVersion: GRPC`) with gRPC health check codes, and optional private service-to-service communication over ECS Service Connect (`AWS::ServiceDiscovery::HttpNamespace`, $0/month).
- **Automatic DNS and TLS**: Attaches the wildcard ACM certificate from SSM to every HTTPS listener and creates a Route 53 alias record `<subdomain>.<hostedZoneName>`.
- **Asset-free CloudFormation templates**: Stacks use `DefaultStackSynthesizer({ generateBootstrapVersionRule: false })` so they do not depend on a standard CDK bootstrap administrator execution role.

## Local Development and Verification

Prerequisites: Node.js 22.18+ (see `.nvmrc`) and npm.

```sh
npm ci
npm run check   # TypeScript typecheck + ESLint + Vitest CDK assertions
npm run synth   # Offline CDK synth with synthetic env/CIDR (no AWS credentials needed)
```

Because this repository is public, never commit an AWS account ID, hosted zone ID, IP address, or `cdk.context.json`. Account, region, and `allowedCidr` are always supplied via environment variables, CI secrets/inputs, or CDK context flags:

```sh
AWS_ACCOUNT_ID=<12-digit-account> AWS_REGION=<region> \
  npx --no-install cdk synth --no-lookups -c allowedCidr=<your-ip>/32
```

## How to Add a New Demo

1. **Create the topic directory** under `<topic>/<demo-name>/` (for example `caching/redis-read-through/` or `networking/sse/`):
   - Add Python service(s) managed with `uv` (`pyproject.toml`, locked `uv.lock`, typed source, `pytest` tests, ARM64-compatible `Dockerfile`).
   - Add a `docker-compose.yml` so the demo runs and can be tested end to end locally before touching AWS.
   - Add a `<topic>/<demo-name>/README.md` covering local run, deploy, test commands, destroy steps, and remaining costs.
2. **Create an independent CDK stack** under `infra/stacks/<demo-name>-demo-stack.ts`:
   - Pass `base.vpc`, `base.cluster`, `lab.ssmParameters`, validated `allowedCidr`, your `subdomain`, and `services` into `FargateAlbDemo`.
   - Use `DefaultStackSynthesizer({ generateBootstrapVersionRule: false })`.
   - For long-lived streams (SSE, WebSocket), set `idleTimeoutSeconds` comfortably above your server keepalive interval.
   - For multi-service gRPC demos, configure distinct `listenerPort`s (e.g. `443` and `8443`), `protocol: 'GRPC'`, `serviceConnectNamespaceName`, and `allowIngressFrom` between peer services.
3. **Register the stack** in `bin/infrastructure.ts` so it synthesizes alongside `LabBaseStack` while remaining independently deployable and destroyable.
4. **Add CDK template tests** under `test/` asserting listener ports, protocol versions, health checks, idle timeout, ARM64 Fargate settings, SSM parameters, and `allowedCidr` security group rules.
5. **Run verification**:
   ```sh
   npm run check
   npm run synth
   ```

## Cost Control

- **`LabBaseStack`**: $0/month while idle (VPC, public subnets, Internet Gateway, and idle ECS cluster have no hourly charges).
- **Per-demo stacks**: Each running demo incurs hourly charges for its ALB and ARM64 Fargate task(s). Always destroy a demo stack (`cdk destroy <DemoStackName>` or the CI destroy action once workflows are enabled) as soon as you finish testing it.
