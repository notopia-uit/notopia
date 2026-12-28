import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parseAllDocuments } from 'yaml';

function render(...args: string[]) {
  return parseAllDocuments(
    execFileSync('helm', ['template', 'test', 'deploy/k8s/charts/ai', ...args], {
      encoding: 'utf8',
    })
  )
    .map((document) => document.toJS())
    .filter(Boolean);
}

test('one migration hook precedes any number of application replicas', () => {
  for (const replicas of [1, 3]) {
    const documents = render('--set', 'istio.enabled=false', '--set', `replicaCount=${replicas}`);
    const jobs = documents.filter((document) => document.kind === 'Job');
    assert.equal(jobs.length, 1);
    const job = jobs[0];
    assert.equal(job.metadata.annotations['helm.sh/hook'], 'pre-install,pre-upgrade');
    assert.equal(job.metadata.annotations['helm.sh/hook-weight'], '-5');
    assert.equal(job.metadata.annotations['helm.sh/hook-delete-policy'], 'before-hook-creation');
    assert.equal(job.spec.backoffLimit, 0);
    assert.equal(job.spec.activeDeadlineSeconds, 300);
    assert.deepEqual(job.spec.template.spec.containers[0].command, ['node', 'migrate.mjs']);
    const account = documents.find(
      (document) =>
        document.kind === 'ServiceAccount' &&
        document.metadata.name === job.spec.template.spec.serviceAccountName
    );
    assert.equal(account.metadata.annotations['helm.sh/hook-weight'], '-10');
    assert.equal(account.automountServiceAccountToken, false);
    const deployment = documents.find((document) => document.kind === 'Deployment');
    assert.equal(deployment.spec.replicas, replicas);
    assert.equal(deployment.spec.template.spec.initContainers, undefined);
    assert.equal(
      job.spec.template.spec.containers[0].image,
      deployment.spec.template.spec.containers[0].image
    );
  }
});

test('homelab supplies existing CNPG-managed credentials and a stable Kafka group', () => {
  const documents = render(
    '-f',
    'deploy/k8s/clusters/homelab/apps/ai/values.yaml',
    '--set',
    'istio.enabled=false'
  );
  const job = documents.find((document) => document.kind === 'Job');
  const deployment = documents.find((document) => document.kind === 'Deployment');
  const env = deployment.spec.template.spec.containers[0].env;
  for (const [suffix, key] of Object.entries({
    HOST: 'host',
    PORT: 'port',
    USER: 'username',
    PASSWORD: 'password',
    NAME: 'dbname',
  })) {
    const entry = env.find((entry) => entry.name === `NOTOPIA_AI_DB_${suffix}`);
    assert.deepEqual(entry.valueFrom.secretKeyRef, {
      name: 'cnpg-notopia-ai-credentials',
      key,
    });
    assert.deepEqual(
      job.spec.template.spec.containers[0].env.find((item) => item.name === entry.name),
      entry
    );
  }
  assert.equal(
    env.find((entry) => entry.name === 'NOTOPIA_AI_KAFKA_BROKERS').value,
    'redpanda.redpanda.svc.cluster.local:9093'
  );
  assert.equal(
    env.find((entry) => entry.name === 'NOTOPIA_AI_KAFKA_GROUP_ID').value,
    'ai-workspace-cleanup'
  );
  assert.equal(
    job.spec.template.spec.containers[0].env.some((entry) =>
      /NOTOPIA_AI_(LLM|REDIS|MEILI|KAFKA)/.test(entry.name)
    ),
    false
  );
  const cluster = parseAllDocuments(
    readFileSync('deploy/k8s/clusters/homelab/infra/cnpg/notopia.cluster.yaml', 'utf8')
  )[0].toJS();
  assert.equal(cluster.metadata.name, 'cnpg-notopia');
  const database = parseAllDocuments(
    readFileSync('deploy/k8s/clusters/homelab/infra/cnpg/notopia-ai.database.yaml', 'utf8')
  )[0].toJS();
  assert.equal(database.spec.cluster.name, 'cnpg-notopia');
  assert.equal(database.spec.name, 'ai');
  assert.equal(database.spec.owner, 'ai');
});
