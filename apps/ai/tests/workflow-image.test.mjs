import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const image = process.env.AI_WORKFLOW_IMAGE;
const database = process.env.AI_WORKFLOW_POSTGRES_URL;

test('packaged Workflow persists a private wait across forced restart', {
  skip: !image || !database,
  timeout: 180000,
}, async () => {
  const name = `notopia-ai-workflow-check-${process.pid}`;
  const id = randomUUID();
  const directory = resolve('tmp/ai');
  const envFile = resolve(directory, `workflow-check-${process.pid}.env`);
  await mkdir(directory, { recursive: true });
  await writeFile(envFile, [
    `WORKFLOW_POSTGRES_URL=${database}`,
    `WORKFLOW_POSTGRES_ENCRYPTION_KEYS=${JSON.stringify([{
      id: 'isolated-test',
      from: '1970-01-01T00:00:00Z',
      key: randomBytes(32).toString('base64'),
    }])}`,
    `WORKFLOW_POSTGRES_JOB_PREFIX=foundation-${id}`,
    // Accelerate recovery only in this disposable fixture, not production.
    'WORKFLOW_POSTGRES_JOB_LOCK_STALE_SECONDS=5',
  ].join('\n'), { mode: 0o600 });
  const docker = async (...args) => (await exec('docker', args, { timeout: 30000, maxBuffer: 2 ** 20 })).stdout;
  const command = (...args) => docker('exec', name, 'node', '/app/workflow-check.cjs', ...args);
  const until = async (predicate) => {
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      if (await predicate()) return;
      await delay(200);
    }
    throw new Error('Workflow image check timed out');
  };
  const boot = async () => {
    await docker('run', '-d', '--name', name, '--network', 'host',
      '--read-only', '--user', '1000:1000', '--tmpfs', '/tmp', '--workdir', '/',
      '--label', 'notopia.proof=workflow-image', '--env-file', envFile,
      '--entrypoint', 'node', image, '/app/workflow-check.cjs', 'serve');
    await until(async () => {
      const logs = await docker('logs', name);
      if ((await docker('inspect', '--format', '{{.State.Running}}', name)).trim() !== 'true') {
        throw new Error(`Workflow host stopped during bootstrap: ${logs}`);
      }
      return logs.includes('"ready":true');
    });
  };
  try {
    // Refuse initialized storage before any World worker can recover its runs.
    await docker('run', '--rm', '--network', 'host', '--env-file', envFile,
      '--entrypoint', 'node', image, '-e', `
        const { DataSource } = require('typeorm');
        (async () => {
          const db = new DataSource({ type: 'postgres', url: process.env.WORKFLOW_POSTGRES_URL });
          await db.initialize();
          try {
            const rows = await db.query("SELECT 1 FROM information_schema.schemata WHERE schema_name IN ('workflow', 'workflow_drizzle', 'graphile_worker')");
            if (rows.length) throw new Error('Image verification requires a fresh empty database');
          } finally { await db.destroy(); }
        })().catch(error => { console.error(error.message); process.exitCode = 1; });
      `);
    await assert.rejects(
      docker('run', '--rm', '--network', 'host', '--env-file', envFile,
        '--entrypoint', 'node', image, 'workflow-check.cjs', 'serve'),
      /workflow_migrations|migrations are pending/
    );
    await docker('run', '--rm', '--network', 'host', '--env-file', envFile,
      '--entrypoint', 'node', image, 'node_modules/@workflow/world-postgres/bin/setup.js');
    await boot();
    const started = await command('start', id);
    const { runId } = JSON.parse(started.trim().split('\n').find((line) => line.startsWith('{"runId"')));
    const duplicate = await command('start', id);
    assert.equal(JSON.parse(duplicate.trim().split('\n').find((line) => line.startsWith('{"runId"'))).runId, runId);
    // A private hook has no externally routable webhook counterpart.
    const privateHook = await fetch(`http://127.0.0.1:8087/.well-known/workflow/v1/webhook/foundation:${id}`, {
      method: 'POST',
    });
    assert.equal(privateHook.status, 404);
    await until(async () => {
      const output = await command('status', runId);
      return output.includes('"status":"running"');
    });
    assert.deepEqual(JSON.parse((await command('head', runId)).trim()), { phase: 'waiting' });
    await docker('kill', name);
    await docker('rm', name);
    await until(async () => !(await docker('ps', '-a', '--filter', `name=^/${name}$`, '--format', '{{.Names}}')).trim());
    await boot();
    const recovered = await command('start', id);
    assert.equal(JSON.parse(recovered.trim().split('\n').find((line) => line.startsWith('{"runId"'))).runId, runId);
    assert.equal(JSON.parse((await command('lookup', id)).trim()).id, runId);
    await until(async () => {
      try { await command('resume', id); return true; } catch { return false; }
    });
    await until(async () => (await command('status', runId)).includes('"status":"completed"'));
    const terminalRetry = await command('start', id);
    assert.equal(JSON.parse(terminalRetry.trim().split('\n').find((line) => line.startsWith('{"runId"'))).runId, runId);
    const terminal = JSON.parse((await command('lookup', id)).trim());
    assert.equal(terminal.id, runId);
    assert.equal(terminal.status, 'completed');
    assert.equal(terminal.exists, true);
    assert.ok(Number.isFinite(new Date(terminal.completedAt).getTime()));
    assert.deepEqual(JSON.parse((await command('stream', runId)).trim()), [
      { phase: 'waiting' }, { phase: 'approved' },
    ]);
    // Another container cannot reach a listener bound only inside this namespace.
    const external = await docker('run', '--rm', '--add-host', 'host.docker.internal:host-gateway',
      '--entrypoint', 'node', image, '-e',
      "fetch('http://host.docker.internal:8087/.well-known/workflow/v1/flow',{method:'POST',signal:AbortSignal.timeout(2000)}).then(()=>process.exit(1),()=>process.exit(0))");
    assert.equal(external.trim(), '');
    await docker('stop', '--time', '15', name);
    await docker('rm', name);
  } catch (error) {
    const existing = await docker('ps', '-a', '--filter', `name=^/${name}$`, '--format', '{{.Names}}');
    if (existing.trim() === name) {
      await writeFile(resolve(directory, 'workflow-image-worker.log'), await docker('logs', name));
    }
    throw error;
  } finally {
    const existing = await docker('ps', '-a', '--filter', `name=^/${name}$`, '--format', '{{.Names}}');
    if (existing.trim() === name) await docker('rm', '-f', name);
    await unlink(envFile);
  }
});
