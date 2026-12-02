import { App, DefaultStackSynthesizer, Stack } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import { describe, expect, it } from 'vitest';
import { loadLabConfig } from '../infra/config.js';
import { FargateAlbDemo, importLabTaskRoles } from '../infra/constructs/fargate-alb-demo.js';
import { LabBaseStack } from '../infra/lab-base-stack.js';

const ENV = { account: '111111111111', region: 'us-east-1' };
const ALLOWED_CIDR = '198.51.100.1/32';
const lab = loadLabConfig();

interface SecurityGroupResource {
  Properties: {
    SecurityGroupIngress?: Array<{
      CidrIp?: string;
      FromPort?: number;
      ToPort?: number;
      IpProtocol?: string;
      SourceSecurityGroupId?: unknown;
    }>;
  };
}

interface SecurityGroupIngressResource {
  Properties: {
    CidrIp?: string;
    FromPort?: number;
    ToPort?: number;
    IpProtocol?: string;
    GroupId?: unknown;
    SourceSecurityGroupId?: unknown;
  };
}

function createBaseAndDemoStack(name: string) {
  const app = new App();
  const base = new LabBaseStack(app, 'LabBaseStack', { env: ENV });
  const demoStack = new Stack(app, name, {
    env: ENV,
    synthesizer: new DefaultStackSynthesizer({ generateBootstrapVersionRule: false }),
  });
  return { app, base, demoStack };
}

describe('FargateAlbDemo reusable construct', () => {
  it('supports single-service HTTP/SSE/WebSocket demos with SSM deploy-time reads and strict ingress', () => {
    const { base, demoStack } = createBaseAndDemoStack('SseExampleStack');
    const taskRoles = importLabTaskRoles(
      demoStack,
      'system-design-lab-ecs-task-execution',
      'system-design-lab-ecs-task',
    );

    new FargateAlbDemo(demoStack, 'SseDemo', {
      vpc: base.vpc,
      cluster: base.cluster,
      ssmParameters: lab.ssmParameters,
      allowedCidr: ALLOWED_CIDR,
      subdomain: 'sse',
      logGroupPrefix: lab.logGroupPrefix,
      idleTimeoutSeconds: 300,
      taskRoles,
      services: [
        {
          id: 'App',
          serviceName: 'sse-orders',
          image: ecs.ContainerImage.fromRegistry('public.ecr.aws/docker/library/python:3.12-slim'),
          containerPort: 8000,
          listenerPort: 443,
          protocol: 'HTTP',
          healthCheckPath: '/health',
          environment: { SSE_KEEPALIVE_SECONDS: '15' },
        },
      ],
    });

    const template = Template.fromStack(demoStack);
    const raw = template.toJSON();

    // Deploy-time SSM parameter reads for hosted zone ID, hosted zone name, and wildcard cert ARN.
    const ssmParams = Object.values(raw.Parameters ?? {}) as Array<{
      Type: string;
      Default: string;
    }>;
    const ssmDefaults = ssmParams
      .filter((p) => p.Type === 'AWS::SSM::Parameter::Value<String>')
      .map((p) => p.Default)
      .sort();
    expect(ssmDefaults).toEqual([
      '/foundation/hosted-zone-id',
      '/foundation/hosted-zone-name',
      '/foundation/wildcard-cert-arn',
    ]);

    // ALB configured with idle timeout > SSE keepalive interval and public scheme.
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::LoadBalancer', {
      Scheme: 'internet-facing',
      Type: 'application',
      LoadBalancerAttributes: Match.arrayWith([
        { Key: 'idle_timeout.timeout_seconds', Value: '300' },
      ]),
    });

    // HTTPS listener on 443 using the SSM wildcard certificate parameter.
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::Listener', 1);
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Port: 443,
      Protocol: 'HTTPS',
      Certificates: [{ CertificateArn: { Ref: Match.stringLikeRegexp('wildcardcertarn') } }],
    });

    // Target group health check for HTTP /health.
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
      Port: 8000,
      Protocol: 'HTTP',
      ProtocolVersion: 'HTTP1',
      TargetType: 'ip',
      HealthCheckPath: '/health',
      Matcher: { HttpCode: '200' },
    });

    // Route 53 alias record referencing SSM hosted zone ID and sse.<zone>.
    template.resourceCountIs('AWS::Route53::RecordSet', 1);
    template.hasResourceProperties('AWS::Route53::RecordSet', {
      Type: 'A',
      HostedZoneId: { Ref: Match.stringLikeRegexp('hostedzoneid') },
      Name: {
        'Fn::Join': ['', ['sse.', { Ref: Match.stringLikeRegexp('hostedzonename') }, '.']],
      },
      AliasTarget: Match.objectLike({
        DNSName: Match.anyValue(),
        HostedZoneId: Match.anyValue(),
      }),
    });

    // ARM64 Fargate task, desiredCount=1, public IP enabled, zero IAM resources synthesized.
    template.hasResourceProperties('AWS::ECS::TaskDefinition', {
      Cpu: '256',
      Memory: '512',
      RequiresCompatibilities: ['FARGATE'],
      RuntimePlatform: {
        CpuArchitecture: 'ARM64',
        OperatingSystemFamily: 'LINUX',
      },
    });
    template.hasResourceProperties('AWS::ECS::Service', {
      DesiredCount: 1,
      LaunchType: 'FARGATE',
      NetworkConfiguration: {
        AwsvpcConfiguration: {
          AssignPublicIp: 'ENABLED',
        },
      },
    });
    template.resourceCountIs('AWS::IAM::Role', 0);
    template.resourceCountIs('AWS::IAM::Policy', 0);

    // Security group invariants: NO ingress rule anywhere allows 0.0.0.0/0 or ::/0;
    // ALB allows ONLY allowedCidr on 443; task allows ONLY ALB SG on 8000.
    const sgs = template.findResources('AWS::EC2::SecurityGroup') as Record<
      string,
      SecurityGroupResource
    >;
    const standaloneIngress = Object.values(
      template.findResources('AWS::EC2::SecurityGroupIngress'),
    ) as SecurityGroupIngressResource[];

    const allInlineIngress = Object.values(sgs).flatMap(
      (sg) => sg.Properties.SecurityGroupIngress ?? [],
    );
    for (const rule of [...allInlineIngress, ...standaloneIngress.map((r) => r.Properties)]) {
      expect(rule.CidrIp).not.toBe('0.0.0.0/0');
    }

    const albSgEntry = Object.entries(sgs).find(([id]) => id.includes('AlbSecurityGroup'))!;
    expect(albSgEntry[1].Properties.SecurityGroupIngress).toEqual([
      expect.objectContaining({
        CidrIp: ALLOWED_CIDR,
        FromPort: 443,
        ToPort: 443,
        IpProtocol: 'tcp',
      }),
    ]);

    expect(standaloneIngress.map((r) => r.Properties)).toEqual([
      expect.objectContaining({
        FromPort: 8000,
        ToPort: 8000,
        IpProtocol: 'tcp',
        SourceSecurityGroupId: { 'Fn::GetAtt': [albSgEntry[0], 'GroupId'] },
      }),
    ]);
  });

  it('supports two-listener gRPC demos with independent gRPC health checks and Service Connect', () => {
    const { base, demoStack } = createBaseAndDemoStack('GrpcExampleStack');
    const taskRoles = importLabTaskRoles(
      demoStack,
      'system-design-lab-ecs-task-execution',
      'system-design-lab-ecs-task',
    );

    new FargateAlbDemo(demoStack, 'GrpcDemo', {
      vpc: base.vpc,
      cluster: base.cluster,
      ssmParameters: lab.ssmParameters,
      allowedCidr: ALLOWED_CIDR,
      subdomain: 'grpc',
      logGroupPrefix: lab.logGroupPrefix,
      idleTimeoutSeconds: 120,
      serviceConnectNamespaceName: 'grpc-demo.system-design-lab.internal',
      taskRoles,
      services: [
        {
          id: 'Order',
          serviceName: 'grpc-order',
          image: ecs.ContainerImage.fromRegistry('public.ecr.aws/docker/library/python:3.12-slim'),
          containerPort: 50051,
          listenerPort: 443,
          protocol: 'GRPC',
          environment: { INVENTORY_ADDR: 'inventory:50052' },
          serviceConnect: 'client',
        },
        {
          id: 'Inventory',
          serviceName: 'grpc-inventory',
          image: ecs.ContainerImage.fromRegistry('public.ecr.aws/docker/library/python:3.12-slim'),
          containerPort: 50052,
          listenerPort: 8443,
          protocol: 'GRPC',
          serviceConnect: {
            dnsName: 'inventory',
            port: 50052,
            ingressPortOverride: 15052,
          },
          allowIngressFrom: [
            {
              fromServiceId: 'Order',
              port: 15052,
              description: 'Private Order-to-Inventory gRPC via Service Connect',
            },
          ],
        },
      ],
    });

    const template = Template.fromStack(demoStack);

    // One shared ALB with two HTTPS listeners (443 for Order, 8443 for Inventory).
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::LoadBalancer', 1);
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::Listener', 2);
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Port: 443,
      Protocol: 'HTTPS',
    });
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Port: 8443,
      Protocol: 'HTTPS',
    });

    // Both target groups use GRPC protocol version and gRPC health check code 0.
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::TargetGroup', 2);
    for (const port of [50051, 50052]) {
      template.hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
        Port: port,
        Protocol: 'HTTP',
        ProtocolVersion: 'GRPC',
        TargetType: 'ip',
        HealthCheckPath: '/grpc.health.v1.Health/Check',
        Matcher: { GrpcCode: '0' },
      });
    }

    // Free HTTP namespace for ECS Service Connect (no Route 53 private hosted zone).
    template.resourceCountIs('AWS::ServiceDiscovery::HttpNamespace', 1);
    template.resourceCountIs('AWS::ServiceDiscovery::PrivateDnsNamespace', 0);

    // Order runs in Service Connect client mode; Inventory registers dnsName=inventory with ingressPortOverride=15052.
    template.hasResourceProperties('AWS::ECS::Service', {
      ServiceName: 'lab-grpc-order',
      ServiceConnectConfiguration: {
        Enabled: true,
        Namespace: 'grpc-demo.system-design-lab.internal',
      },
    });
    template.hasResourceProperties('AWS::ECS::Service', {
      ServiceName: 'lab-grpc-inventory',
      ServiceConnectConfiguration: {
        Enabled: true,
        Namespace: 'grpc-demo.system-design-lab.internal',
        Services: [
          Match.objectLike({
            ClientAliases: [{ DnsName: 'inventory', Port: 50052 }],
            IngressPortOverride: 15052,
          }),
        ],
      },
    });

    // ALB SG accepts ONLY allowedCidr on 443 and 8443; Order -> Inventory private SG rule on 15052 exists.
    const sgs = template.findResources('AWS::EC2::SecurityGroup') as Record<
      string,
      SecurityGroupResource
    >;
    const albSgEntry = Object.entries(sgs).find(([id]) => id.includes('AlbSecurityGroup'))!;
    const orderSgEntry = Object.entries(sgs).find(([id]) => id.includes('OrderTaskSecurityGroup'))!;
    const inventorySgEntry = Object.entries(sgs).find(([id]) =>
      id.includes('InventoryTaskSecurityGroup'),
    )!;

    expect(albSgEntry[1].Properties.SecurityGroupIngress).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ CidrIp: ALLOWED_CIDR, FromPort: 443, ToPort: 443 }),
        expect.objectContaining({ CidrIp: ALLOWED_CIDR, FromPort: 8443, ToPort: 8443 }),
      ]),
    );
    expect(albSgEntry[1].Properties.SecurityGroupIngress).toHaveLength(2);

    template.hasResourceProperties('AWS::EC2::SecurityGroupIngress', {
      GroupId: { 'Fn::GetAtt': [inventorySgEntry[0], 'GroupId'] },
      SourceSecurityGroupId: { 'Fn::GetAtt': [orderSgEntry[0], 'GroupId'] },
      FromPort: 15052,
      ToPort: 15052,
      IpProtocol: 'tcp',
    });

    template.resourceCountIs('AWS::Route53::RecordSet', 1);
    template.resourceCountIs('AWS::IAM::Role', 0);
  });

  it('enforces construct validation guards', () => {
    const { base, demoStack } = createBaseAndDemoStack('InvalidDemoStack');
    const dummyImage = ecs.ContainerImage.fromRegistry('public.ecr.aws/docker/library/python:3.12-slim');

    expect(
      () =>
        new FargateAlbDemo(demoStack, 'WildcardCidr', {
          vpc: base.vpc,
          cluster: base.cluster,
          ssmParameters: lab.ssmParameters,
          allowedCidr: '0.0.0.0/0',
          subdomain: 'bad',
          logGroupPrefix: lab.logGroupPrefix,
          services: [
            {
              id: 'App',
              serviceName: 'bad',
              image: dummyImage,
              containerPort: 8000,
              listenerPort: 443,
              protocol: 'HTTP',
            },
          ],
        }),
    ).toThrow(/0\.0\.0\.0\/0 is rejected/);

    expect(
      () =>
        new FargateAlbDemo(demoStack, 'EmptyServices', {
          vpc: base.vpc,
          cluster: base.cluster,
          ssmParameters: lab.ssmParameters,
          allowedCidr: ALLOWED_CIDR,
          subdomain: 'empty',
          logGroupPrefix: lab.logGroupPrefix,
          services: [],
        }),
    ).toThrow(/at least one service/);

    expect(
      () =>
        new FargateAlbDemo(demoStack, 'DuplicateListenerPort', {
          vpc: base.vpc,
          cluster: base.cluster,
          ssmParameters: lab.ssmParameters,
          allowedCidr: ALLOWED_CIDR,
          subdomain: 'dup',
          logGroupPrefix: lab.logGroupPrefix,
          services: [
            {
              id: 'One',
              serviceName: 'one',
              image: dummyImage,
              containerPort: 8000,
              listenerPort: 443,
              protocol: 'HTTP',
            },
            {
              id: 'Two',
              serviceName: 'two',
              image: dummyImage,
              containerPort: 8001,
              listenerPort: 443,
              protocol: 'HTTP',
            },
          ],
        }),
    ).toThrow(/Duplicate ALB listener port 443/);

    expect(
      () =>
        new FargateAlbDemo(demoStack, 'MissingNamespace', {
          vpc: base.vpc,
          cluster: base.cluster,
          ssmParameters: lab.ssmParameters,
          allowedCidr: ALLOWED_CIDR,
          subdomain: 'ns',
          logGroupPrefix: lab.logGroupPrefix,
          services: [
            {
              id: 'Order',
              serviceName: 'order',
              image: dummyImage,
              containerPort: 50051,
              listenerPort: 443,
              protocol: 'GRPC',
              serviceConnect: 'client',
            },
          ],
        }),
    ).toThrow(/serviceConnectNamespaceName must be set/);
  });
});
