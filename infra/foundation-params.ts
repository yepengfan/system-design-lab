import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import type { Construct } from 'constructs';
import type { LabConfig } from './config.js';

export interface FoundationResources {
  readonly hostedZoneId: string;
  readonly hostedZoneName: string;
  readonly wildcardCertArn: string;
  readonly hostedZone: route53.IHostedZone;
  readonly certificate: acm.ICertificate;
}

/**
 * Resolves infra-foundation outputs from SSM Parameter Store at deploy time
 * using CloudFormation dynamic/SSM parameter types (no synth-time AWS lookups).
 */
export function resolveFoundationResources(
  scope: Construct,
  ssmParameters: LabConfig['ssmParameters'],
): FoundationResources {
  const hostedZoneId = ssm.StringParameter.valueForStringParameter(
    scope,
    ssmParameters.hostedZoneId,
  );
  const hostedZoneName = ssm.StringParameter.valueForStringParameter(
    scope,
    ssmParameters.hostedZoneName,
  );
  const wildcardCertArn = ssm.StringParameter.valueForStringParameter(
    scope,
    ssmParameters.wildcardCertArn,
  );

  const hostedZone = route53.HostedZone.fromHostedZoneAttributes(scope, 'FoundationHostedZone', {
    hostedZoneId,
    zoneName: hostedZoneName,
  });

  const certificate = acm.Certificate.fromCertificateArn(
    scope,
    'FoundationWildcardCert',
    wildcardCertArn,
  );

  return {
    hostedZoneId,
    hostedZoneName,
    wildcardCertArn,
    hostedZone,
    certificate,
  };
}
