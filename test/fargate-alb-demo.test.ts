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

interface SecurityGroupIngressRule {
  CidrIp?: string;
  FromPort?: number;
  ToPort?: number;
  IpProtocol?: string;
  GroupId?: unknown;
  SourceSecurityGroupId?: unknown;
}

interface SecurityGroupResource {
  Properties: {
    SecurityGroupIngress?: SecurityGroupIngressRule[];
  };
}

function createBaseAndDemoStack(name: string) {
  const app = new App();
  const base = new LabBaseStack(app, 'LabBaseStack', { env: ENV });
  const demoStack = new Stack(app, name, {
    env: ENV,
    synthesizer: new DefaultStackSynthesizer({ generateBootstrapVersionRule: false }),
  });
  return { base, demoStack };
}

function findSecurityGroup(template: Template, idFragment: string): [string, SecurityGroupResource] {
  const sgs = template.findResources('AWS::EC2::SecurityGroup') as Record<
    string,
    SecurityGroupResource
  >;
  const entry = Object.entries(sgs).find(([id]) => id.includes(idFragment));
  if (!entry) throw new Error(`SecurityGroup matching "${idFragment}" not found`);
  return entry;
}

function assertNoWildcardIngress(template: Template): void {
  const sgs = Object.values(
    template.findResources('AWS::EC2::SecurityGroup'),
  ) as SecurityGroupResource[];
  const standalone = Object.values(template.findResources('AWS::EC2::SecurityGroupIngress')) as {
    Properties: SecurityGroupIngressRule;
  }[];
  const allRules = [
    ...sgs.flatMap((sg) => sg.Properties.SecurityGroupIngress ?? []),
    ...standalone.map((r) => r.Properties),
  ];
  for (const rule of allRules) {
    expect(rule.CidrIp).not.toBe('0.0.0.0/0');
  }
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
    const ssmDefaults = (
      Object.values(raw.Parameters ?? {}) as Array<{ Type: string; Default: string }>
    )
      .filter((p) => p.Type === 'AWS::SSM::Parameter::Value<String>')
      .map((p) => p.Default)
      .sort();
    expect(ssmDefaults).toEqual([
      '/foundation/hosted-zone-id',
      '/foundation/hosted-zone-name',
      '/foundation/wildcard-cert-arn',
    ]);

    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::LoadBalancer', {
      Scheme: 'internet-facing',
      Type: 'application',
      LoadBalancerAttributes: Match.arrayWith([
        { Key: 'idle_timeout.timeout_seconds', Value: '300' },
      ]),
    });

    template.resourceCountIs('AWS::ElasticLoadBalancingV2::Listener', 1);
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Port: 443,
      Protocol: 'HTTPS',
      Certificates: [{ CertificateArn: { Ref: Match.stringLikeRegexp('wildcardcertarn') } }],
    });

    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
      Port: 8000,
      Protocol: 'HTTP',
      ProtocolVersion: 'HTTP1',
      TargetType: 'ip',
      HealthCheckPath: '/health',
      Matcher: { HttpCode: '200' },
    });

    template.resourceCountIs('AWS::Route53::RecordSet', 1);
    template.hasResourceProperties('AWS::Route53::RecordSet', {
      Type: 'A',
      HostedZoneId: { Ref: Match.stringLikeRegexp('hostedzoneid') },
      Name: {
        'Fn::Join': ['', ['sse.', { Ref: Match.stringLikeRegexp('hostedzonename') }, '.']],
      },
      AliasTarget: Match.objectLike({ DNSName: Match.anyValue(), HostedZoneId: Match.anyValue() }),
    });

    template.hasResourceProperties('AWS::ECS::TaskDefinition', {
      Cpu: '256',
      Memory: '512',
      RequiresCompatibilities: ['FARGATE'],
      RuntimePlatform: { CpuArchitecture: 'ARM64', OperatingSystemFamily: 'LINUX' },
    });
    template.hasResourceProperties('AWS::ECS::Service', {
      DesiredCount: 1,
      LaunchType: 'FARGATE',
      NetworkConfiguration: { AwsvpcConfiguration: { AssignPublicIp: 'ENABLED' } },
    });
    template.resourceCountIs('AWS::IAM::Role', 0);
    template.resourceCountIs('AWS::IAM::Policy', 0);

    assertNoWildcardIngress(template);
    const [albSgId, albSg] = findSecurityGroup(template, 'AlbSecurityGroup');
    expect(albSg.Properties.SecurityGroupIngress).toEqual([
      expect.objectContaining({ CidrIp: ALLOWED_CIDR, FromPort: 443, ToPort: 443, IpProtocol: 'tcp' }),
    ]);
    template.hasResourceProperties('AWS::EC2::SecurityGroupIngress', {
      FromPort: 8000,
      ToPort: 8000,
      IpProtocol: 'tcp',
      SourceSecurityGroupId: { 'Fn::GetAtt': [albSgId, 'GroupId'] },
    });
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

    template.resourceCountIs('AWS::ElasticLoadBalancingV2::LoadBalancer', 1);
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::Listener', 2);
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', { Port: 443, Protocol: 'HTTPS' });
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', { Port: 8443, Protocol: 'HTTPS' });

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

    template.resourceCountIs('AWS::ServiceDiscovery::HttpNamespace', 1);
    template.resourceCountIs('AWS::ServiceDiscovery::PrivateDnsNamespace', 0);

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

    assertNoWildcardIngress(template);
    const [, albSg] = findSecurityGroup(template, 'AlbSecurityGroup');
    const [orderSgId] = findSecurityGroup(template, 'OrderTaskSecurityGroup');
    const [inventorySgId] = findSecurityGroup(template, 'InventoryTaskSecurityGroup');

    expect(albSg.Properties.SecurityGroupIngress).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ CidrIp: ALLOWED_CIDR, FromPort: 443, ToPort: 443 }),
        expect.objectContaining({ CidrIp: ALLOWED_CIDR, FromPort: 8443, ToPort: 8443 }),
      ]),
    );
    expect(albSg.Properties.SecurityGroupIngress).toHaveLength(2);

    template.hasResourceProperties('AWS::EC2::SecurityGroupIngress', {
      GroupId: { 'Fn::GetAtt': [inventorySgId, 'GroupId'] },
      SourceSecurityGroupId: { 'Fn::GetAtt': [orderSgId, 'GroupId'] },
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

    expect(
      () =>
        new FargateAlbDemo(demoStack, 'UnknownPeer', {
          vpc: base.vpc,
          cluster: base.cluster,
          ssmParameters: lab.ssmParameters,
          allowedCidr: ALLOWED_CIDR,
          subdomain: 'peer',
          logGroupPrefix: lab.logGroupPrefix,
          services: [
            {
              id: 'Inventory',
              serviceName: 'inv',
              image: dummyImage,
              containerPort: 50052,
              listenerPort: 8443,
              protocol: 'GRPC',
              allowIngressFrom: [{ fromServiceId: 'Missing', port: 15052 }],
            },
          ],
        }),
    ).toThrow(/unknown peer fromServiceId "Missing"/);
  });
});
