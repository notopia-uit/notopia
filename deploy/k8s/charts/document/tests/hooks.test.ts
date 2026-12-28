import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

import { parseAllDocuments } from 'yaml';

const telemetryFlags = [
  '--experimental-loader=@opentelemetry/instrumentation/hook.mjs',
  '--import=./telemetry.mjs',
];

function render(...args: string[]) {
  return parseAllDocuments(
    execFileSync('helm', ['template', 'test', 'deploy/k8s/charts/document', ...args], {
      encoding: 'utf8',
    })
  )
    .map((document) => document.toJS())
    .filter(Boolean);
}

test('renders the expected hooks without Istio', () => {
  const output = execFileSync(
    'helm',
    ['template', 'test', 'deploy/k8s/charts/document', '--set', 'istio.enabled=false'],
    { encoding: 'utf8' }
  );
  assert.equal((output.match(/^kind: Job$/gm) ?? []).length, 1);
  assert.doesNotMatch(output, /security\.istio\.io/);
  assert.match(output, /helm.sh\/hook: "pre-install,pre-upgrade"/);

  const documents = render('--set', 'istio.enabled=false');
  const jobs = documents.filter((document: any) => document.kind === 'Job');
  const deployment = documents.find((document: any) => document.kind === 'Deployment');
  assert.deepEqual(jobs[0].spec.template.spec.containers[0].command, [
    'node',
    ...telemetryFlags,
    'migrate.mjs',
  ]);
  assert.deepEqual(deployment.spec.template.spec.containers[0].command, [
    'node',
    ...telemetryFlags,
    'main.mjs',
  ]);
});

test('migration and deployment receive the same Redis environment', () => {
  const output = execFileSync(
    'helm',
    [
      'template',
      'test',
      'deploy/k8s/charts/document',
      '--set',
      'istio.enabled=false',
      '--set',
      'scaling.enabled=true',
      '--set',
      'scaling.redisUrlSecret.name=redis',
    ],
    { encoding: 'utf8' }
  );
  assert.equal((output.match(/name: NOTOPIA_DOCUMENT_REDIS_URL/g) ?? []).length, 2);
  assert.equal((output.match(/name: NOTOPIA_DOCUMENT_SCALING_ENABLED/g) ?? []).length, 2);
});
