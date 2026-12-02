# system-design-lab

Hands-on system design demos built with Python services and AWS CDK (TypeScript). Each demo runs locally via Docker Compose and deploys as an independent CDK stack that can be destroyed as soon as testing is complete.

## Layout

```text
system-design-lab/
├── bin/infrastructure.ts             # CDK composition root
├── config/lab.json                   # Non-secret domain, log prefix, and SSM paths
├── infra/
│   ├── config.ts                     # Zod schemas, IPv4 allowedCidr validation, env parsing
│   ├── foundation-params.ts          # Deploy-time SSM Parameter Store lookups
│   ├── lab-base-stack.ts             # Shared VPC (public subnets, 0 NAT) + ECS cluster
│   ├── constructs/fargate-alb-demo.ts# Reusable ALB + ARM64 Fargate construct (HTTP/SSE/WS/gRPC)
│   └── stacks/                       # Independent per-demo stacks (follow-up PRs)
├── test/                             # Vitest unit and CDK template tests
├── networking/                       # First topic: grpc/, sse/, websocket/ (follow-up PRs)
└── <future-topic>/                   # Future topics: caching/, messaging/, database/, ...
```

## Shared CDK Base

- **Foundation prerequisites**: Demo stacks read `/foundation/hosted-zone-id`, `/foundation/hosted-zone-name`, and `/foundation/wildcard-cert-arn` from SSM Parameter Store **at deploy time** (`AWS::SSM::Parameter::Value<String>`, no `cdk.context.json` lookups).
- **`LabBaseStack`** ($0/month idle): 2-AZ public-subnet-only VPC with **0 NAT gateways** (`Fn::GetAZs` for lookup-free offline synth) and a shared ECS Fargate cluster with Container Insights disabled.
- **`FargateAlbDemo`**: Reusable construct supporting both single-service HTTP/SSE/WebSocket demos (one HTTPS listener on `443`, tunable `idleTimeoutSeconds`) and multi-listener gRPC demos (e.g. `443` + `8443` on one ALB with independent server reflection, gRPC target groups and health codes, and private ECS Service Connect via a $0 `HttpNamespace`).
  - Requires IPv4 `-c allowedCidr=<ip>/32` (rejects `0.0.0.0/0` and `/0`) as the sole ALB ingress.
  - Runs 1 ARM64 Fargate task per service with a public IP and task SG ingress limited to the ALB (plus explicitly declared peer services).
  - Uses `DefaultStackSynthesizer({ generateBootstrapVersionRule: false })` for asset-free templates without an administrator bootstrap role.

## Commands

Requires Node.js 22.18+ (`.nvmrc`).

```sh
npm ci
npm run check   # typecheck + eslint + vitest
npm run synth   # offline synth with synthetic env and RFC 5737 CIDR (no AWS calls)
```

Never commit AWS account IDs, hosted zone IDs, IP addresses, or `cdk.context.json`. Pass real values via environment variables, CI secrets/inputs, or `-c allowedCidr=<your-ip>/32`.

## How to Add a Demo

1. **Create `<topic>/<demo>/`**: Python service(s) managed with `uv` (`pyproject.toml`, `uv.lock`, typed code, `pytest`, ARM64 `Dockerfile`), `docker-compose.yml`, and a demo `README.md` (local run, deploy, test, destroy, remaining costs).
2. **Add `infra/stacks/<demo>-demo-stack.ts`**: Compose `FargateAlbDemo` with `base.vpc`, `base.cluster`, `lab.ssmParameters`, validated `allowedCidr`, your `subdomain`, and `services`. Set `idleTimeoutSeconds` above keepalive intervals for SSE/WebSocket, or declare multiple `listenerPort`s + `protocol: 'GRPC'` + `serviceConnectNamespaceName` for multi-service gRPC.
3. **Register the stack** in `bin/infrastructure.ts`.
4. **Add CDK template tests** in `test/` and verify with `npm run check && npm run synth`.

## Cost Control

`LabBaseStack` costs $0/month while idle. Active demo stacks incur hourly ALB and Fargate charges - destroy each demo stack immediately after use.
