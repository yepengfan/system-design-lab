import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  isValidAllowedIpv4Cidr,
  loadLabConfig,
  parseAllowedCidr,
  resolveAllowedCidr,
  resolveAwsEnv,
} from '../infra/config.js';

describe('allowedCidr validation', () => {
  it.each([
    '198.51.100.1/32',
    '203.0.113.0/24',
    '192.0.2.10/32',
    '10.0.0.0/8',
    '1.0.0.0/1',
  ])('accepts valid IPv4 CIDR: %s', (cidr) => {
    expect(isValidAllowedIpv4Cidr(cidr)).toBe(true);
    expect(parseAllowedCidr(cidr)).toBe(cidr);
  });

  it.each([
    '0.0.0.0/0',
    '10.0.0.0/0',
    '198.51.100.1/0',
    '198.51.100.1',
    '198.51.100.1/33',
    '256.0.0.1/32',
    '198.51.100.999/32',
    '01.2.3.4/32',
    '198.51.100.1/08',
    '::/0',
    '2001:db8::1/128',
    'not-a-cidr',
    '',
    '   ',
  ])('rejects invalid or overly broad CIDR: %s', (cidr) => {
    expect(isValidAllowedIpv4Cidr(cidr)).toBe(false);
    expect(() => parseAllowedCidr(cidr)).toThrow(/allowedCidr/);
  });

  it('does not echo raw IP addresses in validation errors', () => {
    const sample = '203.0.113.42/0';
    let caught = '';
    try {
      parseAllowedCidr(sample);
    } catch (error) {
      caught = (error as Error).message;
    }
    expect(caught).toContain('0.0.0.0/0 is rejected');
    expect(caught).not.toContain('203.0.113.42');
  });

  it('prefers explicit CDK context over env fallback and fails when both are absent', () => {
    expect(() => resolveAllowedCidr(undefined, {})).toThrow(/Missing required CDK context/);
    expect(resolveAllowedCidr(undefined, { ALLOWED_CIDR: '198.51.100.2/32' })).toBe(
      '198.51.100.2/32',
    );
    expect(resolveAllowedCidr('198.51.100.7/32', { ALLOWED_CIDR: '198.51.100.2/32' })).toBe(
      '198.51.100.7/32',
    );
  });
});

describe('lab config and AWS env resolution', () => {
  it('loads config/lab.json with expected foundation SSM paths and no secrets', () => {
    const raw = fs.readFileSync('config/lab.json', 'utf8');
    const config = loadLabConfig();
    expect(config.domain).toBe('yepengfan.com');
    expect(config.ssmParameters).toEqual({
      hostedZoneId: '/foundation/hosted-zone-id',
      hostedZoneName: '/foundation/hosted-zone-name',
      wildcardCertArn: '/foundation/wildcard-cert-arn',
    });
    // Public repository safeguard: no 12-digit AWS account ID or IPv4 address in config/lab.json.
    expect(raw).not.toMatch(/\b\d{12}\b/);
    expect(raw).not.toMatch(/\b\d{1,3}(?:\.\d{1,3}){3}\b/);
  });

  it('validates account and region from explicit args or injected env', () => {
    expect(resolveAwsEnv({ account: '111111111111', region: 'us-east-1' })).toEqual({
      account: '111111111111',
      region: 'us-east-1',
    });
    expect(
      resolveAwsEnv({ env: { AWS_ACCOUNT_ID: '222222222222', AWS_REGION: 'ap-southeast-2' } }),
    ).toEqual({
      account: '222222222222',
      region: 'ap-southeast-2',
    });
    expect(() => resolveAwsEnv({ account: 'bad', region: 'us-east-1' })).toThrow();
    expect(() => resolveAwsEnv({ account: '111111111111', region: 'not-a-region' })).toThrow();
  });

  it('rejects bin/infrastructure.ts synth when allowedCidr is absent or 0.0.0.0/0', () => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      AWS_ACCOUNT_ID: '111111111111',
      AWS_REGION: 'us-east-1',
    };
    delete env.ALLOWED_CIDR;

    const missing = spawnSync('npx', ['--no-install', 'tsx', 'bin/infrastructure.ts'], {
      env,
      encoding: 'utf8',
    });
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toContain('Missing required CDK context "allowedCidr"');

    const wildcard = spawnSync('npx', ['--no-install', 'tsx', 'bin/infrastructure.ts'], {
      env: { ...env, ALLOWED_CIDR: '0.0.0.0/0' },
      encoding: 'utf8',
    });
    expect(wildcard.status).not.toBe(0);
    expect(wildcard.stderr).toContain('0.0.0.0/0 is rejected');
  });
});
