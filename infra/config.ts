import { readFileSync } from 'node:fs';
import { z } from 'zod';

export const LAB_BASE_STACK_NAME = 'LabBaseStack';

export const awsAccountSchema = z
  .string()
  .regex(/^\d{12}$/u, 'AWS account must be a 12-digit number');

export const awsRegionSchema = z
  .string()
  .regex(/^[a-z]{2}(?:-[a-z]+)+-\d+$/u, 'AWS region must be a valid AWS region identifier');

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
  return Number.isInteger(prefix) && prefix >= 1 && prefix <= 32;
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

export type EnvMap = Readonly<Record<string, string | undefined>>;

export function resolveAllowedCidr(contextValue: unknown, env: EnvMap = {}): string {
  return parseAllowedCidr(contextValue ?? env.ALLOWED_CIDR);
}

export const labConfigSchema = z
  .object({
    domain: z
      .string()
      .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/u),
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
  env?: EnvMap;
}): AwsEnvConfig {
  const env = options.env ?? {};
  const rawAccount =
    (typeof options.account === 'string' && options.account.trim()) ||
    env.AWS_ACCOUNT_ID?.trim() ||
    env.CDK_DEFAULT_ACCOUNT?.trim() ||
    '';

  const rawRegion =
    (typeof options.region === 'string' && options.region.trim()) ||
    env.AWS_REGION?.trim() ||
    env.CDK_DEFAULT_REGION?.trim() ||
    '';

  return {
    account: awsAccountSchema.parse(rawAccount),
    region: awsRegionSchema.parse(rawRegion),
  };
}
