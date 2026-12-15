import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const report = JSON.parse(readFileSync('.reports/acceptance.json'));
const scenarios = report.flatMap(feature => feature.elements).filter(element => element.type === 'scenario');
assert.equal(scenarios.length, 2, 'Both core Gherkin scenarios must run.');
for (const scenario of scenarios) {
  assert.ok(scenario.steps.length, scenario.name);
  for (const step of scenario.steps) {
    assert.equal(step.result.status, 'passed', `${scenario.name}: ${step.name}`);
  }
}
