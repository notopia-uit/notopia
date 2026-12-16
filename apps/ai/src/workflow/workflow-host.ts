import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  Injectable,
  Module,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkflowModule } from '@workflow/nest';
import { DataSource } from 'typeorm';
import { getWorld } from 'workflow/runtime';

const runtimeFile = typeof __filename === 'string' ? __filename : fileURLToPath(import.meta.url);

@Module({
  imports: [
    WorkflowModule.forRoot({
      skipBuild: true,
      outDir:
        process.env.NOTOPIA_AI_WORKFLOW_BUNDLES ??
        resolve(dirname(runtimeFile), '.nestjs/workflow'),
      manageWorldLifecycle: false,
      preloadBundles: true,
    }),
  ],
})
class PrivateWorkflowModule {}

@Injectable()
export class WorkflowHost implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private app?: INestApplication;
  private database?: DataSource;
  private world?: Awaited<ReturnType<typeof getWorld>>;
  ready = false;

  async isReady() {
    if (process.env.NOTOPIA_AI_WORKFLOW_ENABLED !== 'true') return true;
    if (!this.ready || !this.database) return false;
    try {
      await this.database.query('SELECT 1 FROM workflow.workflow_runs LIMIT 1');
      return true;
    } catch {
      return false;
    }
  }

  async onApplicationBootstrap() {
    if (process.env.NOTOPIA_AI_WORKFLOW_ENABLED !== 'true') return;
    if (!process.env.WORKFLOW_POSTGRES_URL || !process.env.WORKFLOW_POSTGRES_ENCRYPTION_KEYS) {
      throw new Error('Workflow requires its database URL and encryption keys');
    }
    const port = Number(process.env.NOTOPIA_AI_WORKFLOW_PORT ?? 8087);
    if (
      !Number.isInteger(port) ||
      port < 1024 ||
      port > 65535 ||
      port === Number(process.env.NOTOPIA_AI_PORT ?? 8086)
    ) {
      throw new Error('Workflow requires a distinct valid private listener port');
    }
    const keys: unknown = JSON.parse(process.env.WORKFLOW_POSTGRES_ENCRYPTION_KEYS);
    if (
      !Array.isArray(keys) ||
      keys.length === 0 ||
      keys.some(
        (key) =>
          !key ||
          typeof key.id !== 'string' ||
          !key.id.trim() ||
          typeof key.key !== 'string' ||
          Buffer.from(key.key, 'base64').length !== 32 ||
          Buffer.from(key.key, 'base64').toString('base64') !== key.key ||
          typeof key.from !== 'string' ||
          !/(Z|[+]00:00)$/.test(key.from) ||
          !Number.isFinite(Date.parse(key.from))
      ) ||
      new Set(keys.map((key) => key.id)).size !== keys.length ||
      !keys.some((key) => Date.parse(key.from) <= Date.now())
    ) {
      throw new Error('Workflow encryption keys must cover current runs without plaintext windows');
    }
    process.env.WORKFLOW_TARGET = 'custom';
    process.env.WORKFLOW_TARGET_WORLD = '@workflow/world-postgres';
    process.env.WORKFLOW_LOCAL_BASE_URL = `http://127.0.0.1:${port}`;
    process.env.WORKFLOW_POSTGRES_APPLICATION_MANAGED_SHUTDOWN = '1';
    await import('@workflow/world-postgres');
    this.database = new DataSource({
      type: 'postgres',
      url: process.env.WORKFLOW_POSTGRES_URL,
      extra: { max: 1, connectionTimeoutMillis: 5000 },
    });
    try {
      await this.database.initialize();
      const runtimeRequire = createRequire(runtimeFile);
      const journal = JSON.parse(
        readFileSync(
          resolve(
            dirname(runtimeRequire.resolve('@workflow/world-postgres')),
            '../src/drizzle/migrations/meta/_journal.json'
          ),
          'utf8'
        )
      ) as { entries: { when: number }[] };
      const applied = await this.database.query<{ created_at: string }[]>(
        'SELECT created_at FROM workflow_drizzle.workflow_migrations'
      );
      if (
        !journal.entries.every((entry) =>
          applied.some((row) => Number(row.created_at) === entry.when)
        )
      ) {
        throw new Error('Workflow migrations are pending; run the controlled migration job');
      }
      await this.database.query('SELECT 1 FROM graphile_worker.migrations LIMIT 1');
      this.app = await NestFactory.create(PrivateWorkflowModule, {
        logger: false,
        abortOnError: false,
      });
      await this.app.listen(port, '127.0.0.1');
      this.world = await getWorld();
      await this.world.start?.();
      this.ready = true;
    } catch (error) {
      try {
        await this.world?.close?.();
      } finally {
        await this.app?.close();
        if (this.database.isInitialized) await this.database.destroy();
      }
      throw error;
    }
  }

  async beforeApplicationShutdown() {
    this.ready = false;
    if (!this.app) return;
    try {
      await this.world?.close?.();
    } finally {
      await this.app.close();
      if (this.database?.isInitialized) await this.database.destroy();
    }
  }
}
