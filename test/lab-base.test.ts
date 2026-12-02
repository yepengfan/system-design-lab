import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { LabBaseStack } from '../infra/lab-base-stack.js';

const ENV = { account: '111111111111', region: 'us-east-1' };

describe('LabBaseStack', () => {
  it('creates a public-subnet-only VPC with zero NAT gateways and a shared ECS cluster', () => {
    const app = new App();
    const stack = new LabBaseStack(app, 'LabBaseStack', { env: ENV });
    const template = Template.fromStack(stack);

    template.resourceCountIs('AWS::EC2::VPC', 1);
    template.resourceCountIs('AWS::EC2::Subnet', 2);
    template.resourceCountIs('AWS::EC2::InternetGateway', 1);
    template.resourceCountIs('AWS::EC2::NatGateway', 0);
    template.resourceCountIs('AWS::EC2::EIP', 0);
    template.resourceCountIs('AWS::ECS::Cluster', 1);
    template.resourceCountIs('AWS::IAM::Role', 0);
    template.resourceCountIs('AWS::IAM::Policy', 0);

    template.hasResourceProperties('AWS::ECS::Cluster', {
      ClusterName: 'system-design-lab',
    });

    const subnets = Object.values(template.findResources('AWS::EC2::Subnet'));
    expect(subnets).toHaveLength(2);
    for (const subnet of subnets) {
      expect(subnet.Properties.MapPublicIpOnLaunch).toBe(true);
      expect(subnet.Properties.AvailabilityZone).toEqual({
        'Fn::Select': [expect.any(Number), { 'Fn::GetAZs': '' }],
      });
    }

    template.hasOutput('VpcId', { Value: Match.anyValue() });
    template.hasOutput('ClusterName', { Value: Match.anyValue() });
  });

  it('synthesizes offline with no dummy AZ placeholders and no bootstrap version rule', () => {
    const app = new App();
    const stack = new LabBaseStack(app, 'LabBaseStack', { env: ENV });
    const json = Template.fromStack(stack).toJSON();
    const serialized = JSON.stringify(json);

    expect(serialized).not.toContain('dummy1a');
    expect(serialized).not.toContain('dummy1b');
    expect(json.Parameters?.BootstrapVersion).toBeUndefined();
    expect(json.Rules?.CheckBootstrapVersion).toBeUndefined();
  });
});
