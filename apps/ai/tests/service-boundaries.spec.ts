import 'reflect-metadata';
import { Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { UIMessageChunk } from 'ai';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AiController } from '../src/ai/ai.controller';
import { AiService } from '../src/ai/ai.service';
import { AssistantApprovalService } from '../src/ai/approval/approval.service';
import { AssistantAdmissionService } from '../src/ai/assistant-admission.service';
import { AssistantCancellationService } from '../src/ai/assistant-cancellation.service';
import { AssistantResultsService } from '../src/ai/assistant-results.service';
import { AssistantRunsController } from '../src/ai/assistant-runs.controller';
import {
  parseClientResults,
  parseEditorGeneration,
  parseRunCancellation,
  parseRunRequest,
} from '../src/ai/chat-request.dto';
import { EditorGenerationController } from '../src/ai/editor-generation.controller';
import { EditorGenerationService } from '../src/ai/editor-generation.service';
import { AiStreamResponse } from '../src/ai/stream-response';
import { AiError } from '../src/common/ai-error';
import { usageConfig } from '../src/config.factory';
import { AiRunStatus } from '../src/database/entities/ai-run.entity';
import type { SessionRunsService } from '../src/sessions/session-runs.service';
import { SessionCapability, type SessionsService } from '../src/sessions/sessions.service';
import type { AssistantTaskService } from '../src/usage/assistant-task.service';

const workspaceId = '00000000-0000-4000-8000-000000000001';
const sessionId = '00000000-0000-4000-8000-000000000002';
const runId = '00000000-0000-4000-8000-000000000003';
const taskId = '00000000-0000-4000-8000-000000000004';
const noteId = '00000000-0000-4000-8000-000000000005';
const message = { id: 'prompt', role: 'user', parts: [{ type: 'text', text: 'Help' }] };
const resultBody = {
  taskId,
  token: 'a'.repeat(43),
  noteId,
  results: [
    { toolCallId: 'open', toolName: 'openNoteForEditing', output: { noteId, ready: true } },
  ],
};
const stream = () =>
  Promise.resolve(
    new ReadableStream<UIMessageChunk>({
      start(controller) {
        controller.enqueue({ type: 'start', messageId: 'answer' });
        controller.enqueue({ type: 'finish', finishReason: 'stop' });
        controller.close();
      },
    })
  );
const editor = { stream: vi.fn(stream) };
const admission = { createRun: vi.fn(stream), createFromConversation: vi.fn(stream) };
const results = { resumeRun: vi.fn(stream) };
const approvals = {
  resumeRun: vi.fn(() =>
    Promise.reject(new AiError(409, 'approvalNotPending', 'No pending approval.'))
  ),
};
const approvalBody = { runId, taskId, approvalId: 'approval-1', approved: true };
const cancellation = {
  cancelRun: vi.fn(() => Promise.resolve()),
  cancel: vi.fn(() => Promise.resolve()),
};

@Module({
  controllers: [AiController, EditorGenerationController, AssistantRunsController],
  providers: [
    AiService,
    AiStreamResponse,
    { provide: usageConfig.KEY, useValue: { timeoutMs: 1000 } },
    { provide: EditorGenerationService, useValue: editor },
    { provide: AssistantAdmissionService, useValue: admission },
    { provide: AssistantResultsService, useValue: results },
    { provide: AssistantCancellationService, useValue: cancellation },
    { provide: AssistantApprovalService, useValue: approvals },
  ],
})
class BoundaryTestModule {}

describe('responsibility-specific HTTP routes', () => {
  let app: INestApplication;
  let origin: string;
  const base = `/ai/workspaces/${workspaceId}/sessions/${sessionId}`;

  beforeAll(async () => {
    app = await NestFactory.create(BoundaryTestModule, { logger: false });
    await app.listen(0, '127.0.0.1');
    origin = await app.getUrl();
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const post = (path: string, body: unknown, authenticated = true) =>
    fetch(origin + path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(authenticated ? { 'x-forwarded-id': 'writer' } : {}),
      },
      body: JSON.stringify(body),
    });

  it('guards every new route before invoking an owner', async () => {
    for (const path of [
      '/ai/editor/generations',
      `${base}/runs`,
      `${base}/runs/${runId}/client-results`,
      `${base}/runs/${runId}/cancel`,
    ]) {
      const response = await post(path, {}, false);
      expect(response.status).toBe(401);
      await response.text();
    }
    expect(editor.stream).not.toHaveBeenCalled();
    expect(admission.createRun).not.toHaveBeenCalled();
    expect(results.resumeRun).not.toHaveBeenCalled();
    expect(cancellation.cancelRun).not.toHaveBeenCalled();
    expect(approvals.resumeRun).not.toHaveBeenCalled();
  });

  it('dispatches native approval to its owner through the existing run route, never admission', async () => {
    approvals.resumeRun.mockImplementationOnce(stream);
    const response = await post(`${base}/runs`, approvalBody);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(await response.text()).toContain('[DONE]');
    expect(approvals.resumeRun).toHaveBeenCalledWith(
      { ...approvalBody, workspaceId, sessionId },
      'writer',
      expect.any(AbortSignal),
      undefined
    );
    expect(admission.createRun).not.toHaveBeenCalled();
    expect(results.resumeRun).not.toHaveBeenCalled();
    const legacy = await post(`${base}/messages`, approvalBody);
    expect(legacy.status).toBe(400);
    await legacy.text();
    expect(approvals.resumeRun).toHaveBeenCalledTimes(1);
  });

  it('preserves safe owner errors and guards approval requests before dispatch', async () => {
    const response = await post(`${base}/runs`, approvalBody);
    expect(response.status).toBe(409);
    expect(await response.text()).toContain('approvalNotPending');
    expect(admission.createRun).not.toHaveBeenCalled();
    expect(results.resumeRun).not.toHaveBeenCalled();
    const unauthenticated = await post(`${base}/runs`, approvalBody, false);
    expect(unauthenticated.status).toBe(401);
    await unauthenticated.text();
    expect(approvals.resumeRun).toHaveBeenCalledTimes(1);
  });

  it('rejects mixed or forged approval envelopes before invoking either owner', async () => {
    for (const body of [
      { ...approvalBody, message },
      { ...approvalBody, messages: [message] },
      { ...approvalBody, workspaceId },
      { ...approvalBody, userId: 'other' },
      { ...approvalBody, input: { destination: 'different' } },
      { ...approvalBody, approved: 'true' },
      { ...approvalBody, approvals: [{ id: 'approval-1', approved: false }] },
      { runId, taskId, approvals: [{ id: 'approval-1', approved: true }] },
      { ...approvalBody, runId: 'invalid' },
      { ...approvalBody, taskId: 'invalid' },
      { ...approvalBody, approvalId: ' ' },
      { ...approvalBody, approvalId: '' },
      { ...approvalBody, approvalId: 'a'.repeat(201) },
      { runId, taskId, approvalId: 'approval-1' },
      { runId, taskId, approved: true },
    ]) {
      const response = await post(`${base}/runs`, body);
      expect(response.status).toBe(400);
      await response.text();
    }
    expect(approvals.resumeRun).not.toHaveBeenCalled();
    expect(admission.createRun).not.toHaveBeenCalled();
  });

  it('routes editor and saved-session admission directly to their owners, retaining legacy paths', async () => {
    for (const path of ['/ai/editor/generations', '/ai']) {
      const response = await post(path, { workspaceId, messages: [message] });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      expect(await response.text()).toContain('[DONE]');
    }
    for (const path of [`${base}/runs`, `${base}/messages`]) {
      const response = await post(path, { message });
      expect(response.status).toBe(200);
      await response.text();
    }
    expect(editor.stream).toHaveBeenCalledTimes(2);
    expect(admission.createRun).toHaveBeenCalledTimes(2);
    expect(admission.createRun).toHaveBeenLastCalledWith(
      { message },
      'writer',
      workspaceId,
      sessionId,
      expect.any(AbortSignal),
      undefined
    );
    expect(results.resumeRun).not.toHaveBeenCalled();
  });

  it('binds results and cancellation to the path and gateway identity', async () => {
    const response = await post(`${base}/runs/${runId}/client-results`, resultBody);
    expect(response.status).toBe(200);
    await response.text();
    expect(results.resumeRun).toHaveBeenCalledWith(
      { ...resultBody, workspaceId, sessionId, runId, action: 'continue' },
      'writer',
      expect.any(AbortSignal),
      undefined
    );
    const cancelled = await post(`${base}/runs/${runId}/cancel`, { taskId });
    expect(cancelled.status).toBe(204);
    expect(await cancelled.text()).toBe('');
    expect(cancellation.cancelRun).toHaveBeenCalledWith(
      { taskId, workspaceId, sessionId, runId, action: 'cancel' },
      'writer',
      undefined
    );
  });

  it('rejects cross-purpose fields and invalid true-only output before invoking owners', async () => {
    for (const body of [
      { messages: [message], assistantMode: true },
      { messages: [message], action: 'continue' },
    ]) {
      const response = await post('/ai/editor/generations', body);
      expect(response.status).toBe(400);
      await response.text();
    }
    for (const body of [
      { ...resultBody, messages: [message] },
      { ...resultBody, workspaceId },
      { ...resultBody, results: [{ ...resultBody.results[0], output: { noteId, ready: false } }] },
    ]) {
      const response = await post(`${base}/runs/${runId}/client-results`, body);
      expect(response.status).toBe(400);
      await response.text();
    }
    expect(editor.stream).not.toHaveBeenCalled();
    expect(results.resumeRun).not.toHaveBeenCalled();
  });
});

describe('bound request validation and terminal cancellation', () => {
  it('validates approval scope and byte bounds without trimming native IDs', async () => {
    for (const [workspace, session] of [
      ['bad', sessionId],
      [workspaceId, 'bad'],
    ]) {
      await expect(parseRunRequest(approvalBody, workspace, session)).rejects.toMatchObject({
        status: 400,
      });
    }
    await expect(
      parseRunRequest({ ...approvalBody, extra: 'a'.repeat(512000) }, workspaceId, sessionId)
    ).rejects.toMatchObject({ status: 413 });
    const body = { ...approvalBody, approvalId: ' approval-id ', approved: false };
    await expect(parseRunRequest(body, workspaceId, sessionId)).resolves.toEqual({
      purpose: 'approval',
      body: { ...body, workspaceId, sessionId },
    });
  });
  it('rejects invalid binding, duplicate calls, blank call IDs and oversized bodies', async () => {
    expect(() => parseClientResults(resultBody, workspaceId, sessionId, 'invalid')).toThrow();
    for (const results of [
      [resultBody.results[0], resultBody.results[0]],
      [{ ...resultBody.results[0], toolCallId: ' ' }],
    ]) {
      expect(() =>
        parseClientResults({ ...resultBody, results }, workspaceId, sessionId, runId)
      ).toThrow();
    }
    expect(() =>
      parseRunCancellation({ taskId, userId: 'other' }, workspaceId, sessionId, runId)
    ).toThrow();
    await expect(
      parseEditorGeneration({
        messages: [message],
        extra: 'a'.repeat(512000),
      })
    ).rejects.toMatchObject({ status: 413 });
  });

  it('checks live permission and task ownership even for terminal no-ops, preserving outcomes', async () => {
    const binding = {
      owner: { userId: 'writer', workspaceId, sessionId, runId },
      revision: 1,
      deadline: Date.now() + 60000,
    };
    const runs = {
      cancellationBinding: vi.fn().mockResolvedValue(undefined),
      checkpoint: vi.fn().mockResolvedValue(undefined),
    };
    const tasks = { finish: vi.fn().mockResolvedValue(undefined) };
    const sessions = { authorize: vi.fn().mockResolvedValue(undefined) };
    const service = new AssistantCancellationService(
      tasks as unknown as AssistantTaskService,
      runs as unknown as SessionRunsService,
      sessions as unknown as SessionsService
    );
    const body = parseRunCancellation({ taskId }, workspaceId, sessionId, runId);
    await service.cancelRun(body, 'writer');
    expect(sessions.authorize).toHaveBeenCalledWith('writer', workspaceId, SessionCapability.Write);
    expect(tasks.finish).toHaveBeenCalledWith(binding.owner, taskId, 'cancelled');
    expect(runs.checkpoint).not.toHaveBeenCalled();
    runs.cancellationBinding.mockResolvedValue(binding);
    await service.cancelRun(body, 'writer');
    expect(runs.checkpoint).toHaveBeenCalledWith(binding, [], AiRunStatus.Cancelled);
    tasks.finish.mockRejectedValueOnce(new Error('wrong task'));
    runs.checkpoint.mockClear();
    await expect(service.cancelRun(body, 'writer')).rejects.toThrow('wrong task');
    expect(runs.checkpoint).not.toHaveBeenCalled();
    tasks.finish.mockClear();
    sessions.authorize.mockRejectedValueOnce(new Error('revoked'));
    await expect(service.cancelRun(body, 'writer')).rejects.toThrow('revoked');
    expect(tasks.finish).not.toHaveBeenCalled();
  });
});
