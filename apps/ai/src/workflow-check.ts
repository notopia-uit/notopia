import { Redis } from 'ioredis';
import { DataSource } from 'typeorm';
import { getRun, resumeHook } from 'workflow/api';
import { getWorld } from 'workflow/runtime';

import { getDatabaseConfig, usageConfig } from './config.factory';
import { createDatasourceOptions } from './database/database.provider';
import { checkAssistant } from './workflow/assistant-check';
import { foundationWorkflow } from './workflow/foundation.workflow';
import { drainLegacy } from './workflow/legacy-drain';
import { WorkflowExecutionService } from './workflow/workflow-execution.service';
import { WorkflowHost } from './workflow/workflow-host';

async function main() {
  process.env.WORKFLOW_TARGET = 'custom';
  process.env.WORKFLOW_TARGET_WORLD = '@workflow/world-postgres';
  const [command, id] = process.argv.slice(2);
  if (command === 'legacy-drain') {
    if (id && id !== '--fence')
      throw new Error('Use legacy-drain [--fence] after stopping old workers.');
    const database = new DataSource(createDatasourceOptions({ databaseCfg: getDatabaseConfig() }));
    const redis = new Redis(usageConfig().redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
    try {
      await database.initialize();
      await redis.connect();
      console.info(JSON.stringify(await drainLegacy(database, redis, id === '--fence')));
    } finally {
      redis.disconnect();
      if (database.isInitialized) await database.destroy();
    }
    return;
  }
  if (command === 'serve') {
    process.env.NOTOPIA_AI_WORKFLOW_ENABLED = 'true';
    const host = new WorkflowHost();
    await host.onApplicationBootstrap();
    console.info(JSON.stringify({ ready: await host.isReady() }));
    for (const signal of ['SIGTERM', 'SIGINT'] as const) {
      process.once(signal, () => {
        void host.beforeApplicationShutdown().catch((error) => {
          console.error(error);
          process.exitCode = 1;
        });
      });
    }
    return;
  }
  if (!id) throw new Error('Usage: workflow-check.cjs start|lookup|resume|status|stream|head <id>');
  try {
    if (command?.startsWith('assistant-')) {
      await checkAssistant(command, id);
    } else if (command === 'start') {
      const runId = await new WorkflowExecutionService().startOnce(
        id,
        Date.now() + 120000,
        foundationWorkflow,
        [id]
      );
      console.info(JSON.stringify({ runId }));
    } else if (command === 'lookup') {
      console.info(JSON.stringify((await new WorkflowExecutionService().find(id)) ?? null));
    } else if (command === 'resume') {
      await resumeHook(`foundation:${id}`, { approved: true });
    } else if (command === 'status') {
      const run = getRun(id);
      console.info(JSON.stringify({ status: await run.status }));
    } else if (command === 'stream') {
      const chunks: unknown[] = [];
      for await (const chunk of getRun(id).readable) chunks.push(chunk);
      console.info(JSON.stringify(chunks));
    } else if (command === 'head') {
      const reader = getRun(id).readable.getReader();
      try {
        console.info(JSON.stringify((await reader.read()).value));
      } finally {
        await reader.cancel();
      }
    } else {
      throw new Error('Unknown foundation check command');
    }
  } finally {
    const world = await getWorld();
    await world.close?.();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
