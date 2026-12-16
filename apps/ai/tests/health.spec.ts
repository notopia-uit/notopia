import type { Response } from 'express';
import type { DataSource } from 'typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { migrations } from '../database/migrations';
import { HealthController } from '../src/health.controller';
import type { UsageService } from '../src/usage/usage.service';
import type { WorkflowHost } from '../src/workflow/workflow-host';

function controller(
  pingRedis: () => Promise<void>,
  query = vi.fn().mockResolvedValue(migrations.map((migration) => ({ name: new migration().name })))
) {
  return new HealthController(
    { pingRedis } as unknown as UsageService,
    { query } as unknown as DataSource
  );
}

describe('AI health', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('fails readiness while an enabled Workflow host is unavailable without leaking details', async () => {
    vi.stubEnv('NOTOPIA_AI_WORKFLOW_ENABLED', 'true');
    const status = vi.fn();
    const health = new HealthController(
      { pingRedis: vi.fn().mockResolvedValue(undefined) } as unknown as UsageService,
      { query: vi.fn().mockResolvedValue([]) } as unknown as DataSource,
      { isReady: vi.fn().mockResolvedValue(false) } as unknown as WorkflowHost
    );
    await expect(health.ready({ status } as unknown as Response)).resolves.toEqual({
      status: 'down',
      details: {
        redis: { status: 'up' },
        postgres: { status: 'up' },
        workflow: { status: 'down' },
      },
    });
    expect(status).toHaveBeenCalledWith(503);
  });
  it('reports ready when Redis and PostgreSQL answer', async () => {
    const status = vi.fn();
    const health = controller(async () => {});

    await expect(health.ready({ status } as unknown as Response)).resolves.toEqual({
      status: 'up',
      details: { redis: { status: 'up' }, postgres: { status: 'up' } },
    });
    expect(status).not.toHaveBeenCalled();
  });

  it('reports not ready when Redis fails', async () => {
    const status = vi.fn();
    const health = controller(() => Promise.reject(new Error('Redis unavailable')));

    await expect(health.ready({ status } as unknown as Response)).resolves.toEqual({
      status: 'down',
      details: { redis: { status: 'down' }, postgres: { status: 'up' } },
    });
    expect(status).toHaveBeenCalledWith(503);
  });

  it('reports not ready when PostgreSQL fails without exposing driver errors', async () => {
    const status = vi.fn();
    const health = controller(
      async () => {},
      vi.fn().mockRejectedValue(new Error('private connection detail'))
    );
    await expect(health.ready({ status } as unknown as Response)).resolves.toEqual({
      status: 'down',
      details: { redis: { status: 'up' }, postgres: { status: 'down' } },
    });
    expect(status).toHaveBeenCalledWith(503);
  });

  it('keeps liveness independent of dependencies', () => {
    const query = vi.fn();
    const redis = vi.fn();
    expect(controller(redis, query).live()).toEqual({ status: 'up' });
    expect(query).not.toHaveBeenCalled();
    expect(redis).not.toHaveBeenCalled();
  });

  it.each([[], new Error('PostgreSQL unavailable')])(
    'fails startup for pending or unavailable migrations: %s',
    async (result) => {
      const status = vi.fn();
      const query =
        result instanceof Error
          ? vi.fn().mockRejectedValue(result)
          : vi.fn().mockResolvedValue(result);
      await expect(
        controller(async () => {}, query).startup({ status } as unknown as Response)
      ).resolves.toEqual({ status: 'down', details: { migrations: { status: 'down' } } });
      expect(status).toHaveBeenCalledWith(503);
    }
  );

  it('passes startup when all migrations have been applied', async () => {
    const status = vi.fn();
    await expect(
      controller(async () => {}).startup({ status } as unknown as Response)
    ).resolves.toEqual({ status: 'up', details: { migrations: { status: 'up' } } });
    expect(status).not.toHaveBeenCalled();
  });
});
