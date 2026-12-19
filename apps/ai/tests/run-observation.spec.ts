import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { RunObservationController } from '../src/ai/run-observation.controller';
import { RunObservationService } from '../src/ai/run-observation.service';
import { AiError } from '../src/common/ai-error';

const workspace = randomUUID(),
  session = randomUUID(),
  run = randomUUID();
const snapshot = {
  run: { id: run, status: 'running' },
  revision: 2,
  displayOnly: true,
  messages: [],
};
const observations = { snapshot: vi.fn(() => Promise.resolve(snapshot)) };
@Module({
  controllers: [RunObservationController],
  providers: [{ provide: RunObservationService, useValue: observations }],
})
class ObservationModule {}

describe('display-only observation HTTP transport', () => {
  let app: INestApplication;
  let url: string;
  const headers = { 'x-forwarded-id': 'reader' };
  beforeAll(async () => {
    app = await NestFactory.create(ObservationModule, { logger: false });
    await app.listen(0, '127.0.0.1');
    url = `${await app.getUrl()}/ai/workspaces/${workspace}/sessions/${session}/runs/${run}`;
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    observations.snapshot.mockReset().mockResolvedValue(snapshot);
  });

  it('guards status/events, validates cursors and returns current revision without mutation', async () => {
    for (const suffix of ['', '/events']) expect((await fetch(url + suffix)).status).toBe(401);
    expect(observations.snapshot).not.toHaveBeenCalled();
    expect(await (await fetch(url, { headers })).json()).toEqual(snapshot);
    for (const cursor of ['-1', 'future', '3']) {
      expect(
        (await fetch(url + '/events', { headers: { ...headers, 'last-event-id': cursor } })).status
      ).toBe(400);
    }
  });

  it('reconnects with a replacement snapshot and closes terminal runs without executable chunks', async () => {
    observations.snapshot.mockResolvedValue({
      ...snapshot,
      run: { ...snapshot.run, finishedAt: new Date().toISOString() },
    });
    const response = await fetch(url + '/events', {
      headers: { ...headers, 'last-event-id': '1' },
    });
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const text = await response.text();
    expect(text).toContain('id: 2\nevent: snapshot\n');
    expect(text).toContain('"displayOnly":true');
    expect(text).not.toContain('data-assistant-continuation');
    const same = await fetch(url + '/events', { headers: { ...headers, 'last-event-id': '2' } });
    expect(await same.text()).toBe('');
  });

  it('rechecks access during observation and detaches on revocation', async () => {
    observations.snapshot
      .mockResolvedValueOnce(snapshot)
      .mockRejectedValue(new AiError(403, 'forbidden', 'Revoked'));
    const response = await fetch(url + '/events', { headers });
    const text = await response.text();
    expect(text).toContain('event: snapshot');
    expect(text).toContain('event: access-ended');
    expect(observations.snapshot).toHaveBeenCalledTimes(2);
  });

  it('disconnects only the observer and stops querying after reader abort', async () => {
    const abort = new AbortController();
    const response = await fetch(url + '/events', { headers, signal: abort.signal });
    const reader = response.body!.getReader();
    expect((await reader.read()).done).toBe(false);
    abort.abort();
    await reader.cancel().catch(() => {});
    const count = observations.snapshot.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(observations.snapshot).toHaveBeenCalledTimes(count);
  });
});
