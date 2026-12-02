import { CfnOutput, DefaultStackSynthesizer, Fn, Stack, type StackProps } from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import type { Construct } from 'constructs';

export type LabBaseStackProps = StackProps;

/**
 * Shared zero-idle-cost CDK base stack for all system-design-lab demos:
 * - Public-subnet-only VPC across 2 AZs with zero NAT gateways ($0/month)
 * - Shared ECS Fargate cluster with Container Insights disabled ($0/month)
 *
 * Uses DefaultStackSynthesizer without a bootstrap version rule so templates
 * remain asset-free and deployable without an administrator bootstrap role.
 */
export class LabBaseStack extends Stack {
  public readonly vpc: ec2.Vpc;
  public readonly cluster: ecs.Cluster;

  /**
   * Avoids synth-time availability-zone context lookups so offline synthesis
   * works without AWS credentials or cdk.context.json. Each subnet still resolves
   * real AZs at deploy time via CloudFormation Fn::GetAZs.
   */
  public override get availabilityZones(): string[] {
    return [`${this.region}a`, `${this.region}b`];
  }

  constructor(scope: Construct, id: string, props: LabBaseStackProps = {}) {
    super(scope, id, {
      ...props,
      synthesizer: new DefaultStackSynthesizer({ generateBootstrapVersionRule: false }),
    });

    this.vpc = new ec2.Vpc(this, 'LabVpc', {
      vpcName: 'system-design-lab-vpc',
      availabilityZones: [`${this.region}a`, `${this.region}b`],
      natGateways: 0,
      restrictDefaultSecurityGroup: false,
      subnetConfiguration: [
        {
          name: 'public',
          subnetType: ec2.SubnetType.PUBLIC,
          cidrMask: 24,
        },
      ],
    });

    this.vpc.publicSubnets.forEach((subnet, index) => {
      const cfnSubnet = subnet.node.defaultChild as ec2.CfnSubnet;
      cfnSubnet.availabilityZone = Fn.select(index, Fn.getAzs());
    });

    this.cluster = new ecs.Cluster(this, 'LabCluster', {
      clusterName: 'system-design-lab',
      vpc: this.vpc,
      containerInsightsV2: ecs.ContainerInsights.DISABLED,
    });

    new CfnOutput(this, 'VpcId', { value: this.vpc.vpcId });
    new CfnOutput(this, 'ClusterName', { value: this.cluster.clusterName });
  }
}
