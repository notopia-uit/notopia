import { afterEach, describe, expect, it, vi } from 'vitest';

import { envSchema } from '../src/env.validation';
import { WorkflowHost } from '../src/workflow/workflow-host';

describe('Workflow foundation lifecycle', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('does not start a second execution authority when disabled', async () => {
    vi.stubEnv('NOTOPIA_AI_WORKFLOW_ENABLED', 'false');
    const host = new WorkflowHost();
    await host.onApplicationBootstrap();
    expect(host.ready).toBe(false);
    expect(await host.isReady()).toBe(true);
    await host.beforeApplicationShutdown();
  });

  it('refuses enabled workers without server-side database and encryption configuration', async () => {
    vi.stubEnv('NOTOPIA_AI_WORKFLOW_ENABLED', 'true');
    vi.stubEnv('WORKFLOW_POSTGRES_URL', '');
    vi.stubEnv('WORKFLOW_POSTGRES_ENCRYPTION_KEYS', '');
    const host = new WorkflowHost();
    await expect(host.onApplicationBootstrap()).rejects.toThrow('database URL and encryption keys');
    expect(await host.isReady()).toBe(false);
  });

  it('validates the enable switch and private listener port', () => {
    const shape = envSchema.pick({
      NOTOPIA_AI_WORKFLOW_ENABLED: true,
      NOTOPIA_AI_WORKFLOW_PORT: true,
    });
    expect(shape.parse({})).toEqual({
      NOTOPIA_AI_WORKFLOW_ENABLED: 'false',
      NOTOPIA_AI_WORKFLOW_PORT: 8087,
    });
    expect(shape.safeParse({ NOTOPIA_AI_WORKFLOW_PORT: 70000 }).success).toBe(false);
    expect(shape.safeParse({ NOTOPIA_AI_WORKFLOW_ENABLED: 'yes' }).success).toBe(false);
  });

  it.each([
    [],
    [{ id: 'plain', from: '1970-01-01T00:00:00Z', key: null }],
    [{ id: 'short', from: '1970-01-01T00:00:00Z', key: 'c2hvcnQ=' }],
    [{ id: 'future', from: '2099-01-01T00:00:00Z', key: Buffer.alloc(32).toString('base64') }],
    [{ from: '1970-01-01T00:00:00Z', key: Buffer.alloc(32).toString('base64') }],
    [
      { id: 'same', from: '1970-01-01T00:00:00Z', key: Buffer.alloc(32).toString('base64') },
      { id: 'same', from: '2020-01-01T00:00:00Z', key: Buffer.alloc(32).toString('base64') },
    ],
  ])('rejects unsafe key rings before opening a worker connection: %j', async (...entries) => {
    vi.stubEnv('NOTOPIA_AI_WORKFLOW_ENABLED', 'true');
    vi.stubEnv('WORKFLOW_POSTGRES_URL', 'postgres://unused/unused');
    vi.stubEnv('WORKFLOW_POSTGRES_ENCRYPTION_KEYS', JSON.stringify(entries));
    await expect(new WorkflowHost().onApplicationBootstrap()).rejects.toThrow('encryption keys');
  });
});
