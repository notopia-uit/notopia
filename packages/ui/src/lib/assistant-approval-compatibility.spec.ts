import { Chat } from '@ai-sdk/react';
import type { UIMessage, UIMessageChunk } from 'ai';
import { describe, expect, it } from 'vitest';

describe('SDK 6 client approval compatibility', () => {
  it.each([false, true])(
    'submits the native approval response with approved=%s',
    async (approved) => {
      const requests: UIMessage[][] = [];
      const chat = new Chat<UIMessage>({
        sendAutomaticallyWhen: () => false,
        transport: {
          reconnectToStream: () => Promise.resolve(null),
          sendMessages: ({ messages }) => {
            requests.push(structuredClone(messages));
            const chunks: UIMessageChunk[] =
              requests.length === 1
                ? [
                    { type: 'start', messageId: 'approval-message' },
                    {
                      type: 'tool-input-available',
                      toolCallId: 'compatibility-call',
                      toolName: 'sensitiveProof',
                      input: { value: 'exact-input' },
                    },
                    {
                      type: 'tool-approval-request',
                      approvalId: 'compatibility-approval',
                      toolCallId: 'compatibility-call',
                    },
                    { type: 'finish' },
                  ]
                : [
                    { type: 'start', messageId: 'continued-message' },
                    { type: 'text-start', id: 'answer' },
                    { type: 'text-delta', id: 'answer', delta: 'Done' },
                    { type: 'text-end', id: 'answer' },
                    { type: 'finish' },
                  ];
            return Promise.resolve(
              new ReadableStream({
                start(controller) {
                  for (const chunk of chunks) controller.enqueue(chunk);
                  controller.close();
                },
              })
            );
          },
        },
      });
      await chat.sendMessage({ text: 'Run the proof tool' });
      expect(chat.error).toBeUndefined();
      expect(chat.messages.at(-1)?.parts).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'tool-sensitiveProof',
            state: 'approval-requested',
            approval: { id: 'compatibility-approval' },
          }),
        ])
      );

      await chat.addToolApprovalResponse({ id: 'compatibility-approval', approved });
      expect(requests).toHaveLength(1);
      await chat.sendMessage();
      expect(chat.error).toBeUndefined();
      expect(requests).toHaveLength(2);
      expect(requests[1].at(-1)?.parts).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'tool-sensitiveProof',
            state: 'approval-responded',
            toolCallId: 'compatibility-call',
            input: { value: 'exact-input' },
            approval: { id: 'compatibility-approval', approved },
          }),
        ])
      );
    }
  );
});
