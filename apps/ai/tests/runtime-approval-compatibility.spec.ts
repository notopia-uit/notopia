import { streamText, tool, type ModelMessage } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

describe('SDK 6 native approval compatibility', () => {
  it.each([false, true])('resumes an exact tool call with approved=%s', async (approved) => {
    let executions = 0;
    const model = new MockLanguageModelV3({
      doStream: () =>
        Promise.resolve({
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              if (model.doStreamCalls.length === 1) {
                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: 'compatibility-call',
                  toolName: 'sensitiveProof',
                  input: JSON.stringify({ value: 'exact-input' }),
                });
              } else {
                controller.enqueue({ type: 'text-start', id: 'answer' });
                controller.enqueue({ type: 'text-delta', id: 'answer', delta: 'Done' });
                controller.enqueue({ type: 'text-end', id: 'answer' });
              }
              controller.enqueue({
                type: 'finish',
                finishReason: {
                  unified: model.doStreamCalls.length === 1 ? 'tool-calls' : 'stop',
                  raw: undefined,
                },
                usage: {
                  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                  outputTokens: { total: 1, text: 1, reasoning: 0 },
                },
              });
              controller.close();
            },
          }),
        }),
    });
    const tools = {
      sensitiveProof: tool({
        inputSchema: z.object({ value: z.literal('exact-input') }),
        needsApproval: true,
        execute: ({ value }) => {
          executions++;
          return { value };
        },
      }),
    };
    const messages: ModelMessage[] = [{ role: 'user', content: 'Run the proof tool' }];
    const first = streamText({ model, tools, messages, maxRetries: 0 });
    const firstChunks = await Array.fromAsync(first.toUIMessageStream());
    const request = firstChunks.find((chunk) => chunk.type === 'tool-approval-request');
    expect(request).toMatchObject({
      type: 'tool-approval-request',
      toolCallId: 'compatibility-call',
    });
    expect(executions).toBe(0);
    if (!request || request.type !== 'tool-approval-request')
      throw new Error('Missing native approval request');

    const resumed = streamText({
      model,
      tools,
      maxRetries: 0,
      messages: [
        ...messages,
        ...(await first.response).messages,
        {
          role: 'tool',
          content: [
            {
              type: 'tool-approval-response',
              approvalId: request.approvalId,
              approved,
            },
          ],
        },
      ],
    });
    const resumedChunks = await Array.fromAsync(resumed.toUIMessageStream());
    expect(resumedChunks.filter((chunk) => chunk.type === 'error')).toEqual([]);
    expect(await resumed.text).toBe('Done');
    expect(executions).toBe(approved ? 1 : 0);
    expect(model.doStreamCalls).toHaveLength(2);
    expect(model.doStreamCalls[1].prompt).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: 'tool',
          content: expect.arrayContaining([
            expect.objectContaining({
              type: 'tool-result',
              toolCallId: 'compatibility-call',
              toolName: 'sensitiveProof',
              output: approved
                ? { type: 'json', value: { value: 'exact-input' } }
                : expect.objectContaining({ type: 'execution-denied' }),
            }),
          ]),
        }),
      ])
    );
  });
});
