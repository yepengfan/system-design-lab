import { App } from 'aws-cdk-lib';
import {
  LAB_BASE_STACK_NAME,
  loadLabConfig,
  resolveAllowedCidr,
  resolveAwsEnv,
} from '../infra/config.js';
import { LabBaseStack } from '../infra/lab-base-stack.js';

const app = new App();
const env = resolveAwsEnv({
  account: app.node.tryGetContext('account'),
  region: app.node.tryGetContext('region'),
  env: process.env,
});

// Validate lab config and required IPv4 allowedCidr context on every deployable synth.
loadLabConfig();
resolveAllowedCidr(app.node.tryGetContext('allowedCidr'), process.env);

new LabBaseStack(app, LAB_BASE_STACK_NAME, { env });
