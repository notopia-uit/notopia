import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { checkReleaseSecret, parseDocuments } from './secret-validation.ts';

const root = dirname(fileURLToPath(import.meta.url));
const repo = resolve(root, '../../../..');
const services = ['web', 'note', 'authorization', 'billing', 'document', 'search-worker', 'ai'];
const readYaml = (path: string) => parse(readFileSync(path, 'utf8'));
const build = (directory: string) =>
  parseDocuments(execFileSync('kubectl', ['kustomize', directory], { encoding: 'utf8' }));
const render = (name: string, extra: string[] = []) =>
  parseDocuments(
    execFileSync(
      'helm',
      [
        'template',
        name,
        join(root, '../../charts', name),
        '-n',
        'notopia',
        '-f',
        join(root, name === 'notopia-edge' ? 'edge/values.yaml' : `apps/${name}/values.yaml`),
        ...extra,
      ],
      { encoding: 'utf8' }
    )
  );
const edgeRender = () =>
  render('notopia-edge', ['--set', 'security.externalBoundaryAcknowledged=true']);
const set = (values: string[]) => new Set(values);

test('Git-backed releases reconcile on source revisions', () => {
  for (const path of [
    ...services.map((name) => join(root, 'apps', name, 'helmrelease.yaml')),
    join(root, 'edge', 'helmrelease.yaml'),
  ]) {
    const release = readYaml(path);
    assert.equal(release.spec.chart.spec.sourceRef.kind, 'GitRepository', path);
    assert.equal(release.spec.chart.spec.reconcileStrategy, 'Revision', path);
  }
});

test('broker values', () => {
  for (const name of services.filter((s) => s !== 'web' && s !== 'ai')) {
    const values = readYaml(join(root, 'apps', name, 'values.yaml'));
    assert.equal(
      values.env[`NOTOPIA_${name.toUpperCase().replaceAll('-', '_')}_KAFKA_BROKERS`],
      'redpanda.redpanda.svc.cluster.local:9093',
      name
    );
  }
});

test('exact principals and rendered ports', () => {
  const edge = 'cluster.local/ns/notopia/sa/notopia-edge-istio';
  const principal = (name: string) => `cluster.local/ns/notopia/sa/${name}`;
  const expected: Record<string, [string[], string[]]> = {
    web: [['cluster.local/ns/istio-system/sa/default-istio'], ['3000']],
    note: [
      [edge, principal('document')],
      ['8081', '18081', '28081'],
    ],
    authorization: [
      [edge, principal('note'), principal('document'), principal('billing')],
      ['18089', '28089'],
    ],
    billing: [
      [edge, principal('note'), principal('document')],
      ['8084', '18084', '28084'],
    ],
    document: [[edge], ['8082']],
    'search-worker': [[edge], ['28083']],
    ai: [[edge], ['8086']],
  };
  for (const [name, [principals, ports]] of Object.entries(expected)) {
    const docs = render(name);
    const rule = docs.find((d) => d.kind === 'AuthorizationPolicy').spec.rules[0];
    assert.deepEqual(set(rule.from[0].source.principals), set(principals), name);
    assert.deepEqual(set(rule.to[0].operation.ports), set(ports), name);
    assert.deepEqual(
      set(docs.find((d) => d.kind === 'Service').spec.ports.map((p: any) => String(p.port))),
      set(ports),
      name
    );
  }
});

test('additive policies grant AI only each service gRPC port', () => {
  const appPolicies = build(join(root, 'apps')).filter(
    (doc) => doc.kind === 'AuthorizationPolicy' && doc.metadata.namespace === 'notopia'
  );
  const ai = 'cluster.local/ns/notopia/sa/ai';
  for (const [service, port] of Object.entries({
    note: '18081',
    authorization: '18089',
    billing: '18084',
  })) {
    const chart = render(service);
    const labels = chart.find((doc) => doc.kind === 'Deployment').spec.template.metadata.labels;
    const chartPolicies = chart.filter((doc) => doc.kind === 'AuthorizationPolicy');
    const effectivePorts = new Set<string>();
    for (const policy of [...chartPolicies, ...appPolicies]) {
      if (policy.spec.action && policy.spec.action !== 'ALLOW') continue;
      const selector = policy.spec.selector?.matchLabels ?? {};
      if (!Object.entries(selector).every(([key, value]) => labels[key] === value)) continue;
      for (const rule of policy.spec.rules ?? []) {
        for (const from of rule.from ?? [{}]) {
          const principals: string[] | undefined = from.source?.principals;
          if (principals && !principals.includes(ai) && !principals.includes('*')) continue;
          for (const to of rule.to ?? [{}]) {
            const ports: string[] | undefined = to.operation?.ports;
            if (!ports) effectivePorts.add('*');
            else for (const p of ports) effectivePorts.add(String(p));
          }
        }
      }
    }
    assert.deepEqual(effectivePorts, new Set([port]), service);
  }
});

test('only the edge principal can reach identity-header HTTP ports', () => {
  const policies = build(join(root, 'apps')).filter(
    (doc) => doc.kind === 'AuthorizationPolicy' && doc.spec.action === 'DENY'
  );
  for (const [service, port] of Object.entries({ note: '8081', billing: '8084' })) {
    const policy = policies.find(
      (doc) =>
        doc.spec.selector?.matchLabels?.['app.kubernetes.io/name'] === service &&
        doc.spec.selector?.matchLabels?.['app.kubernetes.io/instance'] === service
    );
    assert.ok(policy, `missing HTTP deny policy for ${service}`);
    assert.deepEqual(policy.spec.rules, [
      {
        from: [{ source: { notPrincipals: ['cluster.local/ns/notopia/sa/notopia-edge-istio'] } }],
        to: [{ operation: { ports: [port] } }],
      },
    ]);
  }
});

test('rendered public API rules', () => {
  const docs = edgeRender();
  const rules = docs.find((d) => d.kind === 'AuthorizationPolicy').spec.rules;
  const publicRules = rules
    .filter((r: any) => !('from' in r))
    .flatMap((r: any) =>
      r.to[0].operation.paths.map((path: string) =>
        JSON.stringify([path, r.to[0].operation.methods ?? []])
      )
    );
  const expected = [
    '/note/health/*',
    '/authorization/health/*',
    '/billing/health/*',
    '/document/health/*',
    '/ai/health',
    '/ai/health/*',
    '/search-worker/health/*',
    '/billing/webhooks/stripe',
    '/document/ws/document',
  ].map((p) => JSON.stringify([p, []]));
  expected.push(JSON.stringify(['/billing/plans', ['GET']]));
  assert.deepEqual(set(publicRules), set(expected));
  assert.ok(!docs.some((d) => d.kind === 'HTTPRoute'));
});

test('homelab routes public API traffic through the mutual TLS header proxy', () => {
  const docs = build(join(root, 'edge'));
  const route = docs.find((d) => d.kind === 'HTTPRoute');
  const config = docs.find((d) => d.kind === 'ConfigMap' && d.data['default.conf']);
  const deployment = docs.find((d) => d.kind === 'Deployment');
  const release = docs.find((d) => d.kind === 'HelmRelease');
  const patches = release.spec.postRenderers[0].kustomize.patches;
  const gatewayPatch = parse(patches.find((p: any) => p.target.kind === 'Gateway').patch);
  assert.deepEqual(route.spec.rules[0].backendRefs, [{ name: 'notopia-edge-proxy', port: 8080 }]);
  assert.equal(deployment.spec.template.spec.volumes[0].configMap.name, config.metadata.name);
  assert.equal(gatewayPatch[0].value, 'HTTPS');
  assert.equal(gatewayPatch[1].value.options['gateway.istio.io/tls-terminate-mode'], 'MUTUAL');
  assert.deepEqual(
    set(
      Array.from(
        (config.data['default.conf'] as string).matchAll(/proxy_set_header (X-Forwarded-\w+) "";/g),
        (match) => match[1]
      )
    ),
    set([
      'X-Forwarded-ID',
      'X-Forwarded-Email',
      'X-Forwarded-Name',
      'X-Forwarded-Groups',
      'X-Forwarded-Roles',
    ])
  );
});

test('releases and hashed values', () => {
  for (const [directory, names] of [
    ['edge', ['notopia-edge']],
    ['apps', services],
  ] as const) {
    const docs = build(join(root, directory));
    const releases = docs.filter((d) => d.kind === 'HelmRelease');
    const configmaps = new Map(
      docs.filter((d) => d.kind === 'ConfigMap').map((d) => [d.metadata.name, d])
    );
    assert.deepEqual(set(releases.map((r) => r.metadata.name)), set([...names]));
    for (const { metadata, spec } of releases) {
      const name = metadata.name;
      assert.equal(spec.suspend, false);
      assert.equal(spec.interval, '12h');
      assert.equal(spec.timeout, '10m');
      assert.equal(spec.install.remediation.retries, 0);
      assert.equal(spec.upgrade.remediation.strategy, 'rollback');
      assert.equal(spec.upgrade.remediation.retries, 0);
      assert.equal(spec.upgrade.remediation.remediateLastFailure, name !== 'authorization');
      assert.equal(spec.chart.spec.chart, `./deploy/k8s/charts/${name}`);
      assert.deepEqual(spec.chart.spec.sourceRef, {
        kind: 'GitRepository',
        name: 'notopia',
        namespace: 'flux-system',
      });
      const ref = spec.valuesFrom[0].name;
      assert.ok(configmaps.has(ref));
      assert.match(ref, new RegExp(`^${name}-helm-values-[a-z0-9]{10}$`));
      assert.deepEqual(
        parse((configmaps.get(ref) as any).data['values.yaml']),
        readYaml(
          join(root, directory, directory === 'edge' ? 'values.yaml' : `${name}/values.yaml`)
        )
      );
    }
  }
});

test('web routes through the shared gateway', () => {
  const docs = render('web');
  const service = docs.find((doc) => doc.kind === 'Service');
  assert.equal(service.spec.type ?? 'ClusterIP', 'ClusterIP');
  const route = docs.find((doc) => doc.kind === 'HTTPRoute');
  assert.ok(route.spec.hostnames.includes('notopia.${PUBLIC_DOMAIN}'));
  assert.ok(
    route.spec.parentRefs.some(
      (parent: any) => parent.name === 'default' && parent.namespace === 'istio-system'
    )
  );
});

test('service images use configured tags or digests', () => {
  for (const name of services) {
    const value = readYaml(join(root, 'apps', name, 'values.yaml'));
    assert.ok(value.image.tag || value.image.digest);
    if (name === 'authorization') {
      assert.ok(value.image.tag);
      assert.ok(!value.image.digest);
    }
    const deployment = render(name).find((doc) => doc.kind === 'Deployment');
    assert.equal(
      deployment.spec.template.spec.containers[0].image,
      value.image.digest
        ? `ghcr.io/notopia-uit/${name}@${value.image.digest}`
        : `ghcr.io/notopia-uit/${name}:${value.image.tag}`
    );
  }
});

test('service wiring', () => {
  const values = Object.fromEntries(
    services.map((name) => [name, readYaml(join(root, 'apps', name, 'values.yaml'))])
  );
  for (const [name, value] of Object.entries(values)) {
    assert.equal(
      value.otel.endpoint,
      `http://alloy-alloy.monitoring.svc:${name === 'web' ? 4318 : 4317}`
    );
  }
  assert.equal(values.web.otel.protocol, 'http/protobuf');
  assert.equal(values.note.env.NOTOPIA_NOTE_AUTHENTIK_SCHEME, 'https');
  assert.equal(
    values.document.env.NOTOPIA_DOCUMENT_S3_ENDPOINT,
    'https://rustfs-api.kevinnitro.id.vn'
  );
  assert.ok(values.web.env.DOCUMENT_WS_URL.startsWith('wss://'));
  for (const name of ['note', 'billing', 'authorization'])
    assert.equal(values[name].database.urlSecret.name, `cnpg-notopia-${name}-credentials`);
  for (const name of ['note', 'billing']) {
    assert.equal(values[name].redis.addr, 'valkey:6379');
    assert.equal(values[name].redis.passwordSecret.name, `valkey-credentials-${name}`);
    assert.ok(
      values[name].extraEnv.some(
        (e: any) =>
          e.name === `NOTOPIA_${name.toUpperCase()}_REDIS_USERNAME` &&
          e.valueFrom.secretKeyRef.name === `valkey-credentials-${name}` &&
          e.valueFrom.secretKeyRef.key === 'username'
      )
    );
  }
  assert.deepEqual(values['search-worker'].envFrom, [{ secretRef: { name: 'search-worker' } }]);
  assert.equal(values.ai.route.requestTimeout, '150s');
  assert.deepEqual(
    new Set(
      values.ai.extraEnv.map(
        (e: any) => `${e.valueFrom.secretKeyRef.name}:${e.valueFrom.secretKeyRef.key}`
      )
    ),
    new Set([
      ...['host', 'port', 'username', 'password', 'dbname'].map(
        (key) => `cnpg-notopia-ai-credentials:${key}`
      ),
      'valkey-credentials-ai:url',
      'ai:NOTOPIA_AI_LLM_API_KEY',
      'ai:NOTOPIA_AI_MEILI_API_KEY',
    ])
  );
  assert.equal(
    values.note.env.NOTOPIA_NOTE_MEILISEARCH_NOTE_SEARCH_KEY_UID,
    values['search-worker'].env.NOTOPIA_SEARCH_WORKER_MEILI_NOTE_SEARCH_KEY_UID
  );
  assert.deepEqual(
    set(values.document.extraEnv.map((e: any) => e.valueFrom.secretKeyRef.key)),
    set(['host', 'port', 'username', 'password', 'dbname'])
  );
  assert.ok(
    values.document.extraEnv.every(
      (e: any) => e.valueFrom.secretKeyRef.name === 'cnpg-notopia-document-credentials'
    )
  );
  const addresses: Record<string, Record<string, string>> = {
    note: {
      NOTOPIA_NOTE_SERVICES_AUTHORIZATION_URL: 'authorization:18089',
      NOTOPIA_NOTE_SERVICES_AUTHORIZATION_LIVE_URL:
        'http://authorization:28089/authorization/health/live',
      NOTOPIA_NOTE_SERVICES_BILLING_URL: 'billing:18084',
      NOTOPIA_NOTE_SERVICES_BILLING_LIVE_URL: 'http://billing:28084/billing/health/live',
      NOTOPIA_NOTE_MEILISEARCH_HOST: 'http://meilisearch:7700',
    },
    billing: {
      NOTOPIA_BILLING_SERVICES_AUTHORIZATION_URL: 'authorization:18089',
      NOTOPIA_BILLING_SERVICES_AUTHORIZATION_LIVE_URL:
        'http://authorization:28089/authorization/health/live',
    },
    document: {
      NOTOPIA_DOCUMENT_SERVICES_NOTE_GRPC_URL: 'note:18081',
      NOTOPIA_DOCUMENT_SERVICES_AUTHORIZATION_GRPC_URL: 'authorization:18089',
      NOTOPIA_DOCUMENT_SERVICES_BILLING_GRPC_URL: 'billing:18084',
    },
    'search-worker': { NOTOPIA_SEARCH_WORKER_MEILI_HOST: 'http://meilisearch:7700' },
    ai: {
      NOTOPIA_AI_SERVICES_NOTE_GRPC_URL: 'note:18081',
      NOTOPIA_AI_SERVICES_AUTHORIZATION_GRPC_URL: 'authorization:18089',
      NOTOPIA_AI_SERVICES_BILLING_GRPC_URL: 'billing:18084',
      NOTOPIA_AI_MEILI_HOST: 'http://meilisearch:7700',
    },
  };
  for (const [name, entries] of Object.entries(addresses))
    for (const [key, address] of Object.entries(entries))
      assert.equal(values[name].env[key], address);
  for (const [name, callers] of Object.entries({
    note: ['document'],
    billing: ['note', 'document'],
    authorization: ['note', 'document', 'billing'],
  }))
    for (const caller of callers)
      assert.ok(
        values[name].istio.allowedPrincipals.includes(`cluster.local/ns/notopia/sa/${caller}`)
      );
  const edge = readYaml(join(root, 'edge/values.yaml'));
  assert.equal(edge.security.externalBoundaryAcknowledged, true);
  assert.equal(edge.istio.adminGroup, 'notopia-admins');
  assert.equal(
    edge.istio.jwt.issuer,
    'https://authentik.${PUBLIC_DOMAIN}/application/o/notopia-web/'
  );
  assert.equal(
    edge.istio.jwt.jwksUri,
    'http://authentik-server.authentik/application/o/notopia-web/jwks/'
  );
  for (const rule of edge.istio.publicRules)
    for (const path of rule.paths) {
      assert.ok(!path.slice(0, -1).includes('*'));
      assert.ok(!path.startsWith('/billing/admin'));
    }
});

test('AI secrets exist before its release is resumed', () => {
  const release = build(join(root, 'apps')).find(
    (resource) => resource.kind === 'HelmRelease' && resource.metadata.name === 'ai'
  );
  const secrets = build(join(root, 'infra')).filter((resource) => resource.kind === 'Secret');
  for (const key of ['NOTOPIA_AI_REDIS_URL', 'NOTOPIA_AI_LLM_API_KEY', 'NOTOPIA_AI_MEILI_API_KEY'])
    checkReleaseSecret(release, secrets, 'ai', key);
});

test('rendered edge excludes admin from general JWT', () => {
  const rules = edgeRender().find((d) => d.kind === 'AuthorizationPolicy').spec.rules;
  const general = rules.find((r: any) => r.to?.[0]?.operation?.notPaths);
  assert.deepEqual(
    set(general.to[0].operation.notPaths),
    set(['/billing/admin', '/billing/admin/*'])
  );
  assert.deepEqual(rules.find((r: any) => r.when).when[0].values, ['notopia-admins']);
});

test('values changes rename configmaps', () => {
  const base = join(repo, 'tmp/homelab-wiring');
  mkdirSync(base, { recursive: true });
  const temp = mkdtempSync(join(base, 'values-'));
  try {
    for (const [directory, name, valuesPath] of [
      ['edge', 'notopia-edge', 'values.yaml'],
      ['apps', 'note', 'note/values.yaml'],
    ]) {
      const target = join(temp, directory);
      cpSync(join(root, directory), target, { recursive: true });
      const reference = () =>
        build(target).find((d) => d.kind === 'HelmRelease' && d.metadata.name === name).spec
          .valuesFrom[0].name;
      const before = reference();
      appendFileSync(join(target, valuesPath), '\n# changed values\n');
      assert.notEqual(before, reference());
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
