import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import {
  checkReleaseSecret,
  findSecrets,
  parseDocuments,
  validateSecret,
} from './secret-validation.ts';

const root = dirname(fileURLToPath(import.meta.url));
const repo = resolve(root, '../../../..');
const resources = () =>
  parseDocuments(execFileSync('kubectl', ['kustomize', join(root, 'infra')], { encoding: 'utf8' }));

test('Postgres clusters', () => {
  const docs = resources();
  const clusters = docs.filter((r) => r.kind === 'Cluster');
  assert.deepEqual(
    new Set(clusters.map((r) => r.metadata.name)),
    new Set(
      ['note', 'billing', 'authorization', 'document', 'ai', 'notopia'].map((s) => `cnpg-${s}`)
    )
  );
  for (const { metadata, spec } of clusters) {
    const service = metadata.name.replace(/^cnpg-/, '');
    assert.equal(spec.instances, 1);
    assert.equal(spec.storage.size, service === 'notopia' ? '5Gi' : '1Gi');
    assert.equal(spec.imageCatalogRef.major, 18);
    assert.equal(spec.imageCatalogRef.name, 'postgresql-minimal-trixie');
    const owner = service === 'notopia' ? 'app' : service;
    assert.deepEqual(spec.bootstrap.initdb, { database: owner, owner });
    assert.deepEqual(new Set(spec.managed.services.disabledDefaultServices), new Set(['ro', 'r']));
  }
  const databases = docs.filter((r) => r.kind === 'Database');
  const services = ['note', 'billing', 'authorization', 'document', 'ai'];
  assert.deepEqual(new Set(databases.map((r) => r.spec.name)), new Set(services));
  for (const { spec } of databases) {
    assert.equal(spec.cluster.name, 'cnpg-notopia');
    assert.equal(spec.owner, spec.name);
    assert.equal(spec.databaseReclaimPolicy, 'retain');
    assert.deepEqual(spec.permissions.all, [
      { name: 'public', type: 'revoke' },
      { name: spec.name, type: 'grant' },
    ]);
  }
});

test('infrastructure releases and values', () => {
  const docs = resources();
  const releases = new Map(
    docs.filter((r) => r.kind === 'HelmRelease').map((r) => [r.metadata.name, r])
  );
  const configs = new Map(
    docs.filter((r) => r.kind === 'ConfigMap').map((r) => [r.metadata.name, r])
  );
  const secrets = docs.filter((r) => r.kind === 'Secret' && r.metadata?.namespace === 'notopia');
  for (const service of ['note', 'billing', 'document', 'ai']) {
    const release: any = releases.get(`valkey-${service}`);
    checkReleaseSecret(release, secrets, `valkey-${service}`, 'password');
    const values = parse((configs.get(release.spec.valuesFrom[0].name) as any).data['values.yaml']);
    assert.equal(release.spec.chart.spec.version, '1.0.0');
    assert.ok(values.persistence.enabled);
    assert.equal(values.persistence.size, '1Gi');
    assert.equal(values.replica.enabled, false);
    assert.match(values.extraConfig, /maxmemory-policy noeviction/);
    assert.match(values.extraConfig, /appendonly yes/);
    assert.equal(values.auth.usersExistingSecret, `valkey-${service}`);
  }
  const shared: any = releases.get('valkey-consolidation');
  const sharedValues = parse(
    (configs.get(shared.spec.valuesFrom[0].name) as any).data['values.yaml']
  );
  assert.equal(shared.spec.chart.spec.version, '1.0.0');
  assert.equal(sharedValues.auth.usersExistingSecret, 'valkey-consolidation-users');
  assert.ok(sharedValues.persistence.enabled);
  assert.match(sharedValues.extraConfig, /maxmemory-policy noeviction/);
  assert.match(sharedValues.extraConfig, /appendonly yes/);
  assert.match(sharedValues.auth.aclUsers.ai.permissions, /\+info/);
  for (const name of ['note', 'billing', 'ai', 'document', 'search-worker', 'admin']) {
    assert.equal(sharedValues.auth.aclUsers[name].passwordKey, name);
    checkReleaseSecret(shared, secrets, 'valkey-consolidation-users', name);
  }
  const release: any = releases.get('meilisearch');
  checkReleaseSecret(release, secrets, 'meilisearch', 'MEILI_MASTER_KEY');
  const values = parse((configs.get(release.spec.valuesFrom[0].name) as any).data['values.yaml']);
  assert.equal(values.environment.MEILI_ENV, 'production');
  assert.equal(values.auth.existingMasterKeySecret, 'meilisearch');
  assert.ok(values.persistence.enabled);
});

test('meilisearch route', () => {
  const route = resources().find((r) => r.kind === 'HTTPRoute');
  assert.deepEqual(route.spec.hostnames, ['notopia-meilisearch.${PUBLIC_DOMAIN}']);
  const rule = route.spec.rules[0];
  assert.equal(rule.backendRefs[0].name, 'meilisearch');
  assert.deepEqual(rule.filters.find((f: any) => f.type === 'CORS').cors.allowOrigins, [
    'https://notopia.${PUBLIC_DOMAIN}',
    'https://notopia.${LOCAL_DOMAIN}',
  ]);
});

test('repository secrets are encrypted', () => {
  const output = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      '*.yaml',
      '*.yml',
      '*.json',
    ],
    { cwd: repo, encoding: 'utf8' }
  );
  for (const [path, secret] of findSecrets(
    output
      .split('\0')
      .filter(Boolean)
      .map((path) => join(repo, path))
  ))
    validateSecret(secret, path);
});
