import { strict as assert } from 'node:assert';
import { execFileSync, spawnSync } from 'node:child_process';
import { test } from 'node:test';

import { parseAllDocuments } from 'yaml';

import { assertRecreateUpgrade } from '../../notopia-common-chart/tests/upgrade-assertions.ts';

test('can replace a rolling deployment', () => {
  assertRecreateUpgrade('authorization');
});

test('seeds using the serving image before serving in a recreated pod', () => {
  const output = execFileSync(
    'helm',
    [
      'template',
      'test',
      'deploy/k8s/charts/authorization',
      '--set',
      'istio.enabled=false',
      '--set',
      'database.urlSecret.name=authorization-db',
      '--set',
      'database.urlSecret.key=uri',
    ],
    {
      encoding: 'utf8',
    }
  );
  const resources = parseAllDocuments(output).map((document) => document.toJSON());
  const deployment = resources.find((resource) => resource?.kind === 'Deployment');
  assert.equal(deployment.spec.strategy.type, 'Recreate');
  assert.equal(deployment.spec.replicas, 1);
  const pod = deployment.spec.template.spec;
  assert.deepEqual(pod.containers[0].command, [
    '/bin/sh',
    '-ec',
    './authorization seed-atomic && exec ./authorization serve',
  ]);
  assert.deepEqual(
    pod.containers[0].env.find((env: any) => env.name === 'NOTOPIA_AUTHORIZATION_DATABASE_URL')
      .valueFrom.secretKeyRef,
    { name: 'authorization-db', key: 'uri' }
  );
  assert.equal(
    resources.some((resource) => resource?.kind === 'Job'),
    false
  );
  assert.equal(
    resources.some((resource) => resource?.metadata?.annotations?.['helm.sh/hook']),
    false
  );
  assert.doesNotMatch(output, /security\.istio\.io/);
});

for (const setting of ['replicaCount=0', 'replicaCount=2', 'autoscaling.enabled=true']) {
  test(`rejects ${setting}`, () => {
    const result = spawnSync(
      'helm',
      [
        'template',
        'test',
        'deploy/k8s/charts/authorization',
        '--set',
        'istio.enabled=false',
        '--set',
        setting,
      ],
      { encoding: 'utf8' }
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /authorization requires one replica and no autoscaling/);
  });
}
