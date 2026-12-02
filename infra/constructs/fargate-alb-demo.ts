import { CfnOutput, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as targets from 'aws-cdk-lib/aws-route53-targets';
import * as servicediscovery from 'aws-cdk-lib/aws-servicediscovery';
import { Construct } from 'constructs';
import { parseAllowedCidr, type LabConfig } from '../config.js';
import { resolveFoundationResources, type FoundationResources } from '../foundation-params.js';

export interface ImportedTaskRoles {
  readonly executionRole: iam.IRole;
  readonly taskRole: iam.IRole;
}

/**
 * Imports pre-reviewed ECS task roles (mutable: false) so CI-deployable
 * demo stacks do not synthesize AWS::IAM::Role or AWS::IAM::Policy resources.
 */
export function importLabTaskRoles(
  scope: Construct,
  executionRoleName: string,
  taskRoleName: string,
): ImportedTaskRoles {
  const stack = Stack.of(scope);
  return {
    executionRole: iam.Role.fromRoleArn(
      scope,
      'ImportedEcsTaskExecutionRole',
      `arn:${stack.partition}:iam::${stack.account}:role/${executionRoleName}`,
      { mutable: false },
    ),
    taskRole: iam.Role.fromRoleArn(
      scope,
      'ImportedEcsTaskRole',
      `arn:${stack.partition}:iam::${stack.account}:role/${taskRoleName}`,
      { mutable: false },
    ),
  };
}

export interface ServiceConnectServerConfig {
  /** DNS name peer services in the namespace dial (e.g. "inventory"). */
  readonly dnsName: string;
  /** Port clients dial on dnsName (e.g. 50052). */
  readonly port: number;
  /** Separate Envoy ingress port when the same task also receives direct ALB traffic. */
  readonly ingressPortOverride?: number;
}

export interface PeerServiceIngressRule {
  /** Logical service `id` within the same FargateAlbDemo construct. */
  readonly fromServiceId: string;
  /** TCP port to permit from the peer service's task security group. */
  readonly port: number;
  readonly description?: string;
}

export interface FargateDemoServiceSpec {
  /** Logical construct ID prefix (e.g. "App", "Order", "Inventory"). */
  readonly id: string;
  /** Service name used for ECS service and CloudWatch log group. */
  readonly serviceName: string;
  readonly image: ecs.ContainerImage;
  readonly containerPort: number;
  /** HTTPS listener port on the shared ALB (e.g. 443, or 8443 for a second gRPC service). */
  readonly listenerPort: number;
  readonly protocol: 'HTTP' | 'GRPC';
  readonly healthCheckPath?: string;
  readonly healthyCodes?: string;
  readonly environment?: Record<string, string>;
  readonly cpu?: number;
  readonly memoryLimitMiB?: number;
  readonly serviceConnect?: 'client' | ServiceConnectServerConfig;
  readonly allowIngressFrom?: readonly PeerServiceIngressRule[];
}

export interface FargateAlbDemoProps {
  readonly vpc: ec2.IVpc;
  readonly cluster: ecs.ICluster;
  readonly ssmParameters: LabConfig['ssmParameters'];
  /** Required IPv4 CIDR (0.0.0.0/0 rejected); sole ingress allowed to the ALB. */
  readonly allowedCidr: string;
  /** Subdomain under the foundation hosted zone (e.g. "grpc", "sse", "ws"). */
  readonly subdomain: string;
  readonly logGroupPrefix: string;
  /** ALB idle timeout in seconds (default 60; set above keepalive interval for SSE/WS). */
  readonly idleTimeoutSeconds?: number;
  /** Optional ECS Service Connect HTTP namespace ($0/month); required if any service uses serviceConnect. */
  readonly serviceConnectNamespaceName?: string;
  /** Optional pre-reviewed task roles to avoid synthesizing IAM roles in demo stacks. */
  readonly taskRoles?: ImportedTaskRoles;
  /** One or more Fargate services exposed on distinct HTTPS listener ports of the ALB. */
  readonly services: readonly FargateDemoServiceSpec[];
}

export interface FargateDemoEndpointResources {
  readonly service: ecs.FargateService;
  readonly taskDefinition: ecs.FargateTaskDefinition;
  readonly taskSecurityGroup: ec2.SecurityGroup;
  readonly targetGroup: elbv2.ApplicationTargetGroup;
  readonly listener: elbv2.ApplicationListener;
  readonly logGroup: logs.LogGroup;
}

function validateDemoServices(
  services: readonly FargateDemoServiceSpec[],
  serviceConnectNamespaceName?: string,
): void {
  if (services.length === 0) {
    throw new Error('FargateAlbDemo requires at least one service specification.');
  }

  const seenIds = new Set<string>();
  const seenPorts = new Set<number>();
  for (const spec of services) {
    if (seenIds.has(spec.id)) {
      throw new Error(`Duplicate service id "${spec.id}" in FargateAlbDemo.`);
    }
    seenIds.add(spec.id);
    if (seenPorts.has(spec.listenerPort)) {
      throw new Error(`Duplicate ALB listener port ${spec.listenerPort} in FargateAlbDemo.`);
    }
    seenPorts.add(spec.listenerPort);
    if (spec.serviceConnect && !serviceConnectNamespaceName) {
      throw new Error(
        `Service "${spec.id}" enables serviceConnect, so serviceConnectNamespaceName must be set.`,
      );
    }
  }

  for (const spec of services) {
    for (const rule of spec.allowIngressFrom ?? []) {
      if (!seenIds.has(rule.fromServiceId)) {
        throw new Error(
          `Service "${spec.id}" references unknown peer fromServiceId "${rule.fromServiceId}".`,
        );
      }
    }
  }
}

function buildServiceConnectConfig(
  serviceConnect: FargateDemoServiceSpec['serviceConnect'],
  portMappingName: string,
  namespaceName?: string,
): ecs.ServiceConnectProps | undefined {
  if (!serviceConnect || !namespaceName) return undefined;
  if (serviceConnect === 'client') {
    return { namespace: namespaceName };
  }
  return {
    namespace: namespaceName,
    services: [
      {
        portMappingName,
        dnsName: serviceConnect.dnsName,
        port: serviceConnect.port,
        ingressPortOverride: serviceConnect.ingressPortOverride,
      },
    ],
  };
}

function buildHealthCheck(spec: FargateDemoServiceSpec): elbv2.HealthCheck {
  const shared = {
    interval: Duration.seconds(30),
    timeout: Duration.seconds(5),
    healthyThresholdCount: 2,
    unhealthyThresholdCount: 3,
  };
  if (spec.protocol === 'GRPC') {
    return {
      ...shared,
      path: spec.healthCheckPath ?? '/grpc.health.v1.Health/Check',
      healthyGrpcCodes: spec.healthyCodes ?? '0',
    };
  }
  return {
    ...shared,
    path: spec.healthCheckPath ?? '/health',
    healthyHttpCodes: spec.healthyCodes ?? '200',
  };
}

function wirePeerIngressRules(
  services: readonly FargateDemoServiceSpec[],
  endpoints: Readonly<Record<string, FargateDemoEndpointResources>>,
): void {
  for (const spec of services) {
    const target = endpoints[spec.id];
    if (!target) continue;
    for (const rule of spec.allowIngressFrom ?? []) {
      const source = endpoints[rule.fromServiceId];
      if (!source) continue;
      target.taskSecurityGroup.addIngressRule(
        source.taskSecurityGroup,
        ec2.Port.tcp(rule.port),
        rule.description ?? `Private traffic from ${rule.fromServiceId} to ${spec.id}`,
      );
    }
  }
}

/**
 * Reusable ALB + ARM64 Fargate demo construct for HTTP/SSE/WebSocket and multi-listener gRPC demos.
 * Enforces strict allowedCidr ALB ingress, isolated task SGs, public-subnet ARM64 tasks,
 * and deploy-time SSM lookups for the foundation hosted zone and wildcard certificate.
 */
export class FargateAlbDemo extends Construct {
  public readonly foundation: FoundationResources;
  public readonly albSecurityGroup: ec2.SecurityGroup;
  public readonly alb: elbv2.ApplicationLoadBalancer;
  public readonly aliasRecord: route53.ARecord;
  public readonly namespace?: servicediscovery.HttpNamespace;
  public readonly endpoints: Readonly<Record<string, FargateDemoEndpointResources>>;

  constructor(scope: Construct, id: string, props: FargateAlbDemoProps) {
    super(scope, id);

    validateDemoServices(props.services, props.serviceConnectNamespaceName);
    const allowedCidr = parseAllowedCidr(props.allowedCidr);
    this.foundation = resolveFoundationResources(this, props.ssmParameters);

    if (props.serviceConnectNamespaceName) {
      // HTTP namespace for ECS Service Connect avoids the $0.50/month Route 53 private zone fee.
      this.namespace = new servicediscovery.HttpNamespace(this, 'ServiceConnectNamespace', {
        name: props.serviceConnectNamespaceName,
        description: `ECS Service Connect namespace for ${props.subdomain} demo`,
      });
    }

    this.albSecurityGroup = new ec2.SecurityGroup(this, 'AlbSecurityGroup', {
      vpc: props.vpc,
      description: `Restrict ${props.subdomain} demo ALB ingress strictly to allowedCidr`,
      allowAllOutbound: false,
    });

    this.alb = new elbv2.ApplicationLoadBalancer(this, 'Alb', {
      vpc: props.vpc,
      internetFacing: true,
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
      securityGroup: this.albSecurityGroup,
      idleTimeout: Duration.seconds(props.idleTimeoutSeconds ?? 60),
    });

    const builtEndpoints: Record<string, FargateDemoEndpointResources> = {};
    for (const spec of props.services) {
      builtEndpoints[spec.id] = this.addServiceEndpoint(props, spec, allowedCidr);
    }
    wirePeerIngressRules(props.services, builtEndpoints);

    this.aliasRecord = new route53.ARecord(this, 'AliasRecord', {
      zone: this.foundation.hostedZone,
      recordName: props.subdomain,
      target: route53.RecordTarget.fromAlias(new targets.LoadBalancerTarget(this.alb)),
    });

    new CfnOutput(this, 'AlbDnsName', { value: this.alb.loadBalancerDnsName });
    this.endpoints = builtEndpoints;
  }

  private addServiceEndpoint(
    props: FargateAlbDemoProps,
    spec: FargateDemoServiceSpec,
    allowedCidr: string,
  ): FargateDemoEndpointResources {
    this.albSecurityGroup.addIngressRule(
      ec2.Peer.ipv4(allowedCidr),
      ec2.Port.tcp(spec.listenerPort),
      `HTTPS (${spec.protocol}) for ${spec.serviceName} from allowed CIDR only`,
    );

    const taskSecurityGroup = new ec2.SecurityGroup(this, `${spec.id}TaskSecurityGroup`, {
      vpc: props.vpc,
      description: `Allow ${spec.serviceName} task ingress only from its ALB and declared peers`,
      allowAllOutbound: true,
    });
    taskSecurityGroup.addIngressRule(
      this.albSecurityGroup,
      ec2.Port.tcp(spec.containerPort),
      `${spec.serviceName} traffic from ALB only`,
    );
    this.albSecurityGroup.addEgressRule(
      taskSecurityGroup,
      ec2.Port.tcp(spec.containerPort),
      `Forward listener ${spec.listenerPort} to ${spec.serviceName}`,
    );

    const logGroup = new logs.LogGroup(this, `${spec.id}LogGroup`, {
      logGroupName: `${props.logGroupPrefix}/${spec.serviceName}`,
      retention: logs.RetentionDays.ONE_WEEK,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    const taskDefinition = new ecs.FargateTaskDefinition(this, `${spec.id}TaskDef`, {
      cpu: spec.cpu ?? 256,
      memoryLimitMiB: spec.memoryLimitMiB ?? 512,
      runtimePlatform: {
        cpuArchitecture: ecs.CpuArchitecture.ARM64,
        operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
      },
      executionRole: props.taskRoles?.executionRole,
      taskRole: props.taskRoles?.taskRole,
    });

    const portMappingName = `${spec.serviceName}-port`;
    const isGrpc = spec.protocol === 'GRPC';
    taskDefinition.addContainer(`${spec.id}Container`, {
      image: spec.image,
      portMappings: [
        {
          name: portMappingName,
          containerPort: spec.containerPort,
          protocol: ecs.Protocol.TCP,
          appProtocol: isGrpc ? ecs.AppProtocol.grpc : ecs.AppProtocol.http,
        },
      ],
      environment: spec.environment,
      logging: ecs.LogDrivers.awsLogs({
        logGroup,
        streamPrefix: spec.serviceName,
      }),
    });

    const serviceConnectConfiguration = buildServiceConnectConfig(
      spec.serviceConnect,
      portMappingName,
      this.namespace?.namespaceName,
    );

    const service = new ecs.FargateService(this, `${spec.id}Service`, {
      cluster: props.cluster,
      serviceName: `lab-${spec.serviceName}`,
      taskDefinition,
      desiredCount: 1,
      assignPublicIp: true,
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
      securityGroups: [taskSecurityGroup],
      minHealthyPercent: 0,
      maxHealthyPercent: 200,
      circuitBreaker: { enable: true, rollback: true },
      serviceConnectConfiguration,
    });
    if (serviceConnectConfiguration && this.namespace) {
      service.node.addDependency(this.namespace);
    }

    const targetGroup = new elbv2.ApplicationTargetGroup(this, `${spec.id}TargetGroup`, {
      vpc: props.vpc,
      port: spec.containerPort,
      protocol: elbv2.ApplicationProtocol.HTTP,
      protocolVersion: isGrpc
        ? elbv2.ApplicationProtocolVersion.GRPC
        : elbv2.ApplicationProtocolVersion.HTTP1,
      targetType: elbv2.TargetType.IP,
      deregistrationDelay: Duration.seconds(15),
      healthCheck: buildHealthCheck(spec),
      targets: [service],
    });

    const listener = this.alb.addListener(`${spec.id}HttpsListener`, {
      port: spec.listenerPort,
      protocol: elbv2.ApplicationProtocol.HTTPS,
      open: false,
      certificates: [this.foundation.certificate],
      sslPolicy: elbv2.SslPolicy.RECOMMENDED_TLS,
      defaultTargetGroups: [targetGroup],
    });

    const endpointValue =
      spec.listenerPort === 443
        ? `https://${props.subdomain}.${this.foundation.hostedZoneName}`
        : `${props.subdomain}.${this.foundation.hostedZoneName}:${spec.listenerPort}`;
    new CfnOutput(this, `${spec.id}Endpoint`, { value: endpointValue });

    return {
      service,
      taskDefinition,
      taskSecurityGroup,
      targetGroup,
      listener,
      logGroup,
    };
  }
}
