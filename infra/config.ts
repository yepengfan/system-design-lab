import { readFileSync } from 'node:fs';
import type { App } from 'aws-cdk-lib';
import { z } from 'zod';

export const STACK_NAMES = {
  base: 'LabBaseStack',
} as const;

export const awsAccountSchema = z
  .string()
  .regex(/^\d{12}$/u, 'AWS account must be a 12-digit number');

export const awsRegionSchema = z
  .string()
  .regex(/^[a-z]{2}(?:-[a-z]+)+-\d+$/u, 'AWS region must be a valid AWS region identifier');

export const imageTagSchema = z
  .string()
  .regex(/^[A-Za-z0-9_.-]{1,128}$/u, 'Image tag must be 1-128 safe characters');

const IPV4_CIDR_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/u;

/**
 * Validates that a value is a non-zero-prefix IPv4 CIDR block (/1 through /32).
 * Rejects 0.0.0.0/0, any /0 block, IPv6, leading zeros, and malformed strings.
 */
export function isValidAllowedIpv4Cidr(value: string): boolean {
  const match = IPV4_CIDR_RE.exec(value);
  if (!match) return false;
  const octets = match.slice(1, 5);
  const prefixRaw = match[5];
  if (!prefixRaw) return false;
  for (const raw of octets) {
    if (raw.length > 1 && raw.startsWith('0')) return false;
    const num = Number(raw);
    if (!Number.isInteger(num) || num < 0 || num > 255) return false;
  }
  if (prefixRaw.length > 1 && prefixRaw.startsWith('0')) return false;
  const prefix = Number(prefixRaw);
  if (!Number.isInteger(prefix) || prefix < 1 || prefix > 32) return false;
  return true;
}

export const allowedCidrSchema = z
  .string()
  .refine(
    isValidAllowedIpv4Cidr,
    'allowedCidr must be a valid IPv4 CIDR with prefix /1 to /32 (0.0.0.0/0 is rejected)',
  );

export function parseAllowedCidr(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(
      'Missing required CDK context "allowedCidr". Provide an IPv4 CIDR such as -c allowedCidr=<your-ip>/32 (0.0.0.0/0 is rejected).',
    );
  }
  const result = allowedCidrSchema.safeParse(value.trim());
  if (!result.success) {
    // Never echo the raw value in errors to prevent accidental IP disclosure in public logs.
    throw new Error(
      'Invalid CDK context "allowedCidr": must be a valid IPv4 CIDR with prefix /1 to /32 (0.0.0.0/0 is rejected).',
    );
  }
  return result.data;
}

export function resolveAllowedCidrFromApp(app: App): string {
  const raw = app.node.tryGetContext('allowedCidr') ?? process.env.ALLOWED_CIDR;
  return parseAllowedCidr(raw);
}

export const labConfigSchema = z
  .object({
    domain: z
      .string()
      .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/u),
    ecrPrefix: z.string().regex(/^[a-z0-9][a-z0-9-]*$/u),
    logGroupPrefix: z.string().regex(/^\/[a-z0-9][a-z0-9-/]*$/u),
    ssmParameters: z
      .object({
        hostedZoneId: z.string().startsWith('/'),
        hostedZoneName: z.string().startsWith('/'),
        wildcardCertArn: z.string().startsWith('/'),
      })
      .strict(),
  })
  .strict();

export type LabConfig = z.infer<typeof labConfigSchema>;

export function loadLabConfig(path = 'config/lab.json'): LabConfig {
  return labConfigSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

export interface AwsEnvConfig {
  readonly account: string;
  readonly region: string;
}

export function resolveAwsEnv(options: {
  account?: unknown;
  region?: unknown;
} = {}): AwsEnvConfig {
  const rawAccount =
    (typeof options.account === 'string' && options.account.trim()) ||
    process.env.AWS_ACCOUNT_ID?.trim() ||
    process.env.CDK_DEFAULT_ACCOUNT?.trim() ||
    '';

  const rawRegion =
    (typeof options.region === 'string' && options.region.trim()) ||
    process.env.AWS_REGION?.trim() ||
    process.env.CDK_DEFAULT_REGION?.trim() ||
    '';

  const account = awsAccountSchema.parse(rawAccount);
  const region = awsRegionSchema.parse(rawRegion);
  return { account, region };
}
