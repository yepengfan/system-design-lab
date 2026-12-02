import { App } from 'aws-cdk-lib';
import {
  loadLabConfig,
  resolveAllowedCidrFromApp,
  resolveAwsEnv,
  STACK_NAMES,
} from '../infra/config.js';
import { LabBaseStack } from '../infra/lab-base-stack.js';

const app = new App();
const env = resolveAwsEnv({
  account: app.node.tryGetContext('account'),
  region: app.node.tryGetContext('region'),
});

// Validate lab config and required IPv4 allowedCidr context on every deployable synth.
loadLabConfig();
resolveAllowedCidrFromApp(app);

new LabBaseStack(app, STACK_NAMES.base, { env });
