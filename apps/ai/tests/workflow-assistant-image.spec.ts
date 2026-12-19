import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

import { Server, ServerCredentials } from '@grpc/grpc-js';
import { AuthorizationServiceService } from '@notopia-uit/pb/authorization';
import { BillingServiceService } from '@notopia-uit/pb/billing';
import { NoteServiceService } from '@notopia-uit/pb/note';
import { it } from 'vitest';

const exec = promisify(execFile);
const image = process.env.AI_WORKFLOW_ASSISTANT_IMAGE;
const worldUrl = process.env.AI_WORKFLOW_POSTGRES_URL;
const appUrl = process.env.AI_WORKFLOW_ASSISTANT_POSTGRES_URL;
const redisUrl = process.env.AI_TEST_REDIS_URL;

it.skipIf(!image || !worldUrl || !appUrl || !redisUrl)(
  'packaged assistant resumes browser handoff after restart and settles Stop',
  async () => {
    const name = `notopia-ai-assistant-check-${process.pid}`;
    const kafkaName = `${name}-kafka`;
    const origin = 'http://127.0.0.1:18086';
    const directory = resolve('../../tmp/ai');
    await mkdir(directory, { recursive: true });
    const envFile = resolve(directory, `assistant-check-${process.pid}.env`);
    const inputFile = resolve(directory, `assistant-check-${process.pid}.json`);
    const workspaceId = randomUUID();
    const noteId = randomUUID();
    let mode: 'browser' | 'stall' = 'browser';
    let providerCalls = 0;
    let activeRequests = 0;
    let disconnected = 0;
    const requests: unknown[] = [];
    const grpc = new Server();
    grpc.addService(AuthorizationServiceService, {
      getUserWorkspaceItemPermissions(_call, callback) {
        callback(null, { canRead: true, canWrite: true, canDelete: true });
      },
      hasWorkspaceItemPermission(_call, callback) {
        callback(null, { hasPermission: true });
      },
    });
    grpc.addService(NoteServiceService, {
      getNote(_call, callback) {
        callback(null, {
          note: { id: noteId, name: 'Proof note', folderId: '', tags: [], updatedAt: undefined },
        });
      },
      getWorkspaceByNote(_call, callback) {
        callback(null, { workspace: { id: workspaceId, name: 'Proof', slug: 'proof' } });
      },
    });
    grpc.addService(BillingServiceService, {
      getWorkspaceEntitlements(_call, callback) {
        callback(null, {
          entitlements: {
            workspaceId,
            plan: 0,
            status: 0,
            features: undefined,
            limits: { aiCreditsMonthly: 10 },
          },
        });
      },
    });
    const grpcPort = await new Promise<number>((done, reject) =>
      grpc.bindAsync('127.0.0.1:0', ServerCredentials.createInsecure(), (error, port) =>
        error ? reject(error) : done(port)
      )
    );
    const provider = createServer(async (request, response) => {
      let text = '';
      for await (const chunk of request) text += chunk;
      const body = JSON.parse(text);
      requests.push(body);
      providerCalls++;
      if (mode === 'stall') {
        activeRequests++;
        response.on('close', () => {
          activeRequests--;
          disconnected++;
        });
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        response.write(': waiting\n\n');
        return;
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      const output = (delta, finish_reason = null) =>
        response.write(
          `data: ${JSON.stringify({
            id: 'proof',
            object: 'chat.completion.chunk',
            created: 1,
            model: 'proof',
            choices: [{ index: 0, delta, finish_reason }],
          })}\n\n`
        );
      if (body.messages.some((message) => message.role === 'tool')) {
        output({ content: 'Done' });
        output({}, 'stop');
      } else {
        output({
          tool_calls: [
            {
              index: 0,
              id: 'open-proof',
              type: 'function',
              function: { name: 'openNoteForEditing', arguments: JSON.stringify({ noteId }) },
            },
          ],
        });
        output({}, 'tool_calls');
      }
      response.end('data: [DONE]\n\n');
    });
    await new Promise<void>((done) => provider.listen(0, '127.0.0.1', done));
    const address = provider.address();
    assert.ok(address && typeof address !== 'string');
    const db = new URL(appUrl!);
    await writeFile(
      envFile,
      [
        'NOTOPIA_AI_WORKFLOW_ENABLED=true',
        'NOTOPIA_AI_WORKFLOW_ADMISSIONS=true',
        'NOTOPIA_AI_PORT=18086',
        'NOTOPIA_AI_LOG_LEVEL=error',
        'NOTOPIA_AI_KAFKA_BROKERS=127.0.0.1:19093',
        `NOTOPIA_AI_KAFKA_GROUP_ID=proof-${randomUUID()}`,
        `WORKFLOW_POSTGRES_URL=${worldUrl}`,
        `WORKFLOW_POSTGRES_ENCRYPTION_KEYS=${JSON.stringify([{ id: 'test', from: '1970-01-01T00:00:00Z', key: randomBytes(32).toString('base64') }])}`,
        `WORKFLOW_POSTGRES_JOB_PREFIX=assistant-${randomUUID()}`,
        'WORKFLOW_POSTGRES_JOB_LOCK_STALE_SECONDS=5',
        `NOTOPIA_AI_DB_HOST=${db.hostname}`,
        `NOTOPIA_AI_DB_PORT=${db.port}`,
        `NOTOPIA_AI_DB_USER=${decodeURIComponent(db.username)}`,
        `NOTOPIA_AI_DB_PASSWORD=${decodeURIComponent(db.password)}`,
        `NOTOPIA_AI_DB_NAME=${db.pathname.slice(1)}`,
        `NOTOPIA_AI_REDIS_URL=${redisUrl}`,
        `NOTOPIA_AI_LLM_BASE_URL=http://127.0.0.1:${address.port}/v1`,
        'NOTOPIA_AI_LLM_API_KEY=proof',
        'NOTOPIA_AI_LLM_MODEL=proof',
        ...['NOTE', 'AUTHORIZATION', 'BILLING'].map(
          (service) => `NOTOPIA_AI_SERVICES_${service}_GRPC_URL=127.0.0.1:${grpcPort}`
        ),
        'NOTOPIA_AI_MEILI_HOST=http://127.0.0.1:1',
        'NOTOPIA_AI_MEILI_API_KEY=proof',
      ].join('\n'),
      { mode: 0o600 }
    );
    const docker = async (...args: string[]) =>
      (await exec('docker', args, { timeout: 60000, maxBuffer: 2 ** 22 })).stdout;
    const command = (...args: string[]) =>
      docker('exec', name, 'node', '/app/workflow-check.cjs', ...args);
    const json = (output: string) =>
      JSON.parse(
        output
          .trim()
          .split('\n')
          .filter((line) => line.startsWith('{') || line.startsWith('['))
          .at(-1)!
      );
    const until = async (predicate: () => Promise<boolean> | boolean) => {
      const deadline = Date.now() + 60000;
      while (Date.now() < deadline) {
        if (await predicate()) return;
        await delay(100);
      }
      throw new Error('Durable assistant check timed out');
    };
    const input = async (value: unknown) => {
      await writeFile(inputFile, JSON.stringify(value));
    };
    const boot = async () => {
      await input({});
      await docker(
        'run',
        '-d',
        '--name',
        name,
        '--network',
        'host',
        '--read-only',
        '--user',
        '1000:1000',
        '--tmpfs',
        '/tmp',
        '--mount',
        `type=bind,source=${inputFile},target=/tmp/input.json,readonly`,
        '--label',
        'notopia.proof=workflow-assistant-image',
        '--env-file',
        envFile,
        '--entrypoint',
        'node',
        image!,
        '/app/main.cjs'
      );
      await until(async () => {
        try {
          return (await fetch(origin + '/ai/health/ready')).status === 200;
        } catch {
          return false;
        }
      });
    };
    try {
      // Refuse shared storage before migrations or worker recovery.
      await docker(
        'run',
        '--rm',
        '--network',
        'host',
        '--env-file',
        envFile,
        '--entrypoint',
        'node',
        image!,
        '-e',
        `
      const {DataSource}=require('typeorm');
      (async()=>{for(const url of [process.env.WORKFLOW_POSTGRES_URL,${JSON.stringify(appUrl)}]){
        const db=new DataSource({type:'postgres',url});await db.initialize();
        try{const rows=await db.query("SELECT 1 FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema')");
        if(rows.length)throw Error('Assistant image test requires fresh empty databases');}finally{await db.destroy();}
      }})().catch(e=>{console.error(e.message);process.exitCode=1;});
    `
      );
      for (const path of ['migrate.cjs', 'node_modules/@workflow/world-postgres/bin/setup.js'])
        await docker(
          'run',
          '--rm',
          '--network',
          'host',
          '--env-file',
          envFile,
          '--entrypoint',
          'node',
          image!,
          path
        );
      await docker(
        'run',
        '-d',
        '--name',
        kafkaName,
        '--label',
        'notopia.proof=workflow-assistant-image',
        '--network',
        'host',
        '--tmpfs',
        '/var/lib/redpanda/data:rw,mode=1777',
        'docker.redpanda.com/redpandadata/redpanda:v26.2.8',
        'redpanda',
        'start',
        '--mode',
        'dev-container',
        '--smp',
        '1',
        '--kafka-addr',
        'internal://0.0.0.0:19093',
        '--advertise-kafka-addr',
        'internal://127.0.0.1:19093',
        '--rpc-addr',
        '0.0.0.0:33147',
        '--advertise-rpc-addr',
        '127.0.0.1:33147',
        '--set',
        'redpanda.admin=[{"address":"127.0.0.1","port":19644}]'
      );
      await until(async () => {
        try {
          return (await fetch('http://127.0.0.1:19644/v1/status/ready')).status === 200;
        } catch {
          return false;
        }
      });
      await boot();
      const headers = { 'content-type': 'application/json', 'x-forwarded-id': 'proof-user' };
      const sessionBase = `${origin}/ai/workspaces/${workspaceId}/sessions`;
      const post = (url: string, body: unknown) =>
        fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        });
      const begin = async (timeoutMs?: number) => {
        const prompt = {
          id: randomUUID(),
          role: 'user',
          parts: [{ type: 'text', text: 'Open proof note' }],
        };
        if (timeoutMs) {
          await input({
            owner: { userId: 'proof-user', workspaceId },
            timeoutMs,
            prompt,
          });
          return json(await command('assistant-start', '/tmp/input.json'));
        }
        const created = await post(sessionBase, {});
        assert.equal(created.status, 201);
        const session = await created.json();
        const abort = new AbortController();
        const response = await fetch(`${sessionBase}/${session.id}/runs`, {
          method: 'POST',
          headers,
          signal: abort.signal,
          body: JSON.stringify({ message: prompt }),
        });
        assert.equal(response.status, 200);
        const reader = response.body!.getReader();
        let content = '';
        let task;
        while (!task) {
          const next = await reader.read();
          assert.equal(next.done, false);
          content += new TextDecoder().decode(next.value);
          for (const line of content.split('\n')) {
            if (!line.startsWith('data: {')) continue;
            const chunk = JSON.parse(line.slice(6));
            if (chunk.type === 'data-assistant-task') task = chunk.data;
          }
        }
        // Lost HTTP attachment must not cancel the durable generation.
        abort.abort();
        await reader.cancel().catch(() => {});
        const owner = {
          userId: 'proof-user',
          workspaceId,
          sessionId: session.id,
          runId: task.runId,
        };
        await input({ owner });
        const state = json(await command('assistant-state', '/tmp/input.json'));
        return { owner, runId: state.workflowRunId, deadline: task.expiresAt };
      };
      const started = await begin();
      const accounting = async () =>
        json(
          await docker(
            'exec',
            name,
            'node',
            '-e',
            `
          const Redis=require('ioredis');
          const redis=new Redis(process.env.NOTOPIA_AI_REDIS_URL);
          (async()=>{try{
            console.log(JSON.stringify({
              used:await redis.get(${JSON.stringify(`ai:usage:${workspaceId}:${new Date().toISOString().slice(0, 7)}`)}),
              leases:await redis.zcard(${JSON.stringify(`ai:streams:${createHash('sha256').update('proof-user').digest('hex')}`)})
            }));
          }finally{redis.disconnect();}})().catch(e=>{console.error(e.message);process.exitCode=1;});
        `
          )
        );
      await input(started);
      await until(
        async () =>
          json(await command('assistant-state', '/tmp/input.json')).status === 'awaiting-client'
      );
      assert.equal(providerCalls, 1);
      await until(async () => (await accounting()).leases === 0);
      assert.equal((await accounting()).used, '1');
      const statusUrl = `${sessionBase}/${started.owner.sessionId}/runs/${started.owner.runId}`;
      assert.equal((await fetch(statusUrl)).status, 401);
      const observed = await (await fetch(statusUrl, { headers })).json();
      assert.equal(observed.displayOnly, true);
      assert.equal(observed.run.status, 'awaiting-client');
      assert.ok(!JSON.stringify(observed).includes('ai:wait:'));
      const observerAbort = new AbortController();
      const observation = await fetch(`${statusUrl}/events`, {
        headers,
        signal: observerAbort.signal,
      });
      const observer = observation.body!.getReader();
      const observedChunk = new TextDecoder().decode((await observer.read()).value);
      assert.ok(observedChunk.includes('event: snapshot'));
      assert.ok(observedChunk.includes('"displayOnly":true'));
      observerAbort.abort();
      await observer.cancel().catch(() => {});
      assert.equal(providerCalls, 1);
      await docker('kill', name);
      await docker('rm', name);
      await boot();
      await input({
        ...started,
        body: {
          taskId: started.owner.runId,
          token: 'workflow-owned-authenticated-result',
          noteId,
          results: [
            {
              toolCallId: 'open-proof',
              toolName: 'openNoteForEditing',
              output: { noteId, ready: true },
            },
          ],
        },
      });
      const resultInput = JSON.parse(
        await (await import('node:fs/promises')).readFile(inputFile, 'utf8')
      );
      const continued = await post(`${statusUrl}/client-results`, resultInput.body);
      assert.equal(continued.status, 200);
      const resumedChunks = (await continued.text())
        .split('\n')
        .filter((line) => line.startsWith('data: {'))
        .map((line) => JSON.parse(line.slice(6)));
      assert.ok(JSON.stringify(resumedChunks).includes('Done'));
      assert.equal(resumedChunks.filter((chunk) => chunk.type === 'finish').length, 1);
      assert.equal(
        resumedChunks.filter((chunk) => chunk.type === 'tool-input-available').length,
        0
      );
      await until(
        async () => json(await command('assistant-state', '/tmp/input.json')).status === 'completed'
      );
      assert.equal(providerCalls, 2);
      assert.equal((await accounting()).used, '1');
      assert.equal(
        json(await command('assistant-state', '/tmp/input.json')).deadline,
        started.deadline
      );
      // A consumed browser result must not restart the model or debit another credit.
      await assert.rejects(command('assistant-results', '/tmp/input.json'));
      assert.equal(providerCalls, 2);
      const chunks = json(await command('stream', started.runId));
      assert.equal(chunks.filter((chunk) => chunk.type === 'tool-input-available').length, 1);
      assert.ok(JSON.stringify(chunks).includes('Done'));
      assert.ok(!JSON.stringify(chunks).includes('ai:wait:'));
      mode = 'stall';
      const stopped = await begin();
      await until(() => activeRequests === 1);
      await input(stopped);
      assert.equal(
        (
          await post(
            `${sessionBase}/${stopped.owner.sessionId}/runs/${stopped.owner.runId}/cancel`,
            { taskId: stopped.owner.runId }
          )
        ).status,
        204
      );
      await until(() => disconnected === 1 && activeRequests === 0);
      await until(async () => json(await command('status', stopped.runId)).status === 'completed');
      assert.equal(json(await command('assistant-state', '/tmp/input.json')).status, 'cancelled');
      assert.equal(providerCalls, 3);
      assert.equal(requests.length, 3);
      assert.deepEqual(await accounting(), { used: '2', leases: 0 });
      await assert.rejects(command('assistant-results', '/tmp/input.json'));
      assert.equal(providerCalls, 3);
      // The original admission deadline also aborts a live provider branch; no
      // continuation lease or later callback may extend it.
      const expired = await begin(12000);
      await until(() => activeRequests === 1);
      await input(expired);
      await until(() => disconnected === 2 && activeRequests === 0);
      await until(async () => json(await command('status', expired.runId)).status === 'completed');
      const expiredState = json(await command('assistant-state', '/tmp/input.json'));
      assert.equal(expiredState.status, 'interrupted');
      assert.equal(expiredState.deadline, expired.deadline);
      assert.deepEqual(await accounting(), { used: '3', leases: 0 });
      assert.equal(providerCalls, 4);
      // A killed effect-bearing step is not silently replayed. Its accounting
      // lease may survive until its original TTL; do not force-release uncertain work.
      const crashed = await begin();
      await until(() => activeRequests === 1);
      await input(crashed);
      await docker('kill', name);
      await docker('rm', name);
      await until(() => disconnected === 3 && activeRequests === 0);
      await boot();
      await input(crashed);
      await until(async () => json(await command('status', crashed.runId)).status === 'failed');
      await until(
        async () => json(await command('assistant-state', '/tmp/input.json')).status === 'failed'
      );
      assert.equal(providerCalls, 5);
      assert.equal((await accounting()).used, '4');
    } catch (error) {
      const exists = (
        await docker('ps', '-a', '--filter', `name=^/${name}$`, '--format', '{{.Names}}')
      ).trim();
      if (exists === name)
        await writeFile(
          resolve(directory, 'workflow-assistant-worker.log'),
          await docker('logs', name)
        );
      throw error;
    } finally {
      const exists = (
        await docker('ps', '-a', '--filter', `name=^/${name}$`, '--format', '{{.Names}}')
      ).trim();
      if (exists === name) await docker('rm', '-f', name);
      if (
        (
          await docker('ps', '-a', '--filter', `name=^/${kafkaName}$`, '--format', '{{.Names}}')
        ).trim()
      )
        await docker('rm', '-f', kafkaName);
      provider.closeAllConnections();
      await new Promise<void>((done) => provider.close(() => done()));
      grpc.forceShutdown();
      await unlink(envFile);
      await unlink(inputFile).catch(() => {});
    }
  },
  240000
);
