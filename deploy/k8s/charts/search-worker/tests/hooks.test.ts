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
    execFileSync('helm', ['template', 'test', 'deploy/k8s/charts/search-worker', ...args], {
      encoding: 'utf8',
    })
  )
    .map((document) => document.toJS())
    .filter(Boolean);
}

test('renders the expected hooks without Istio', () => {
  const output = execFileSync(
    'helm',
    ['template', 'test', 'deploy/k8s/charts/search-worker', '--set', 'istio.enabled=false'],
    { encoding: 'utf8' }
  );
  assert.equal((output.match(/^kind: Job$/gm) ?? []).length, 1);
  assert.doesNotMatch(output, /security\.istio\.io/);
  assert.match(output, /helm.sh\/hook: "post-install,post-upgrade"/);
  assert.match(output, /- seed\.mjs/);

  const documents = render('--set', 'istio.enabled=false');
  const jobs = documents.filter((document: any) => document.kind === 'Job');
  const deployment = documents.find((document: any) => document.kind === 'Deployment');
  assert.deepEqual(jobs[0].spec.template.spec.containers[0].command, ['node', 'seed.mjs']);
  assert.deepEqual(deployment.spec.template.spec.containers[0].command, [
    'node',
    ...telemetryFlags,
    'main.mjs',
  ]);
});

test('seed and deployment receive the same Redis environment', () => {
  const output = execFileSync(
    'helm',
    [
      'template',
      'test',
      'deploy/k8s/charts/search-worker',
      '--set',
      'istio.enabled=false',
      '--set',
      'redis.urlSecret.name=redis',
    ],
    { encoding: 'utf8' }
  );
  assert.equal((output.match(/name: NOTOPIA_SEARCH_WORKER_REDIS_URL/g) ?? []).length, 2);
});
