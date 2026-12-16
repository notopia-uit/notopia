import { Chat } from '@ai-sdk/react';
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  type UIMessage,
  type UIMessageChunk,
} from 'ai';
import { describe, expect, it } from 'vitest';

describe('SDK 6 client approval compatibility', () => {
  it('waits for every pending approval, so single-decision transport must reject multiplicity', () => {
    const message: UIMessage = {
      id: 'multiple-approvals',
      role: 'assistant',
      parts: [
        {
          type: 'tool-sensitiveProof',
          toolCallId: 'first-call',
          state: 'approval-responded',
          input: { value: 'first' },
          approval: { id: 'first-approval', approved: true },
        },
        {
          type: 'tool-sensitiveProof',
          toolCallId: 'second-call',
          state: 'approval-requested',
          input: { value: 'second' },
          approval: { id: 'second-approval' },
        },
      ],
    };
    expect(lastAssistantMessageIsCompleteWithApprovalResponses({ messages: [message] })).toBe(
      false
    );
    message.parts[1] = {
      type: 'tool-sensitiveProof',
      toolCallId: 'second-call',
      state: 'approval-responded',
      input: { value: 'second' },
      approval: { id: 'second-approval', approved: false },
    };
    expect(lastAssistantMessageIsCompleteWithApprovalResponses({ messages: [message] })).toBe(true);
  });

  it.each([
    { approved: false, automatic: false },
    { approved: true, automatic: false },
    { approved: false, automatic: true },
    { approved: true, automatic: true },
  ])(
    'submits approved=$approved with automatic=$automatic through the same HTTP route',
    async ({ approved, automatic }) => {
      const requests: UIMessage[][] = [];
      const urls: string[] = [];
      let complete!: () => void;
      const continued = new Promise<void>((resolve) => {
        complete = resolve;
      });
      const chat = new Chat<UIMessage>({
        sendAutomaticallyWhen: automatic
          ? lastAssistantMessageIsCompleteWithApprovalResponses
          : () => false,
        onFinish: () => {
          if (requests.length === 2) complete();
        },
        transport: new DefaultChatTransport({
          api: 'https://api.test/chat',
          fetch: (input, init) => {
            urls.push(String(input));
            requests.push(JSON.parse(String(init?.body)).messages);
            if (requests.length > 2) throw new Error('Unexpected repeated approval submission');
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
                    ...(approved
                      ? [
                          {
                            type: 'tool-output-available' as const,
                            toolCallId: 'compatibility-call',
                            output: { completed: true },
                          },
                        ]
                      : [
                          {
                            type: 'tool-output-denied' as const,
                            toolCallId: 'compatibility-call',
                          },
                        ]),
                    { type: 'start-step' },
                    { type: 'text-start', id: 'answer' },
                    { type: 'text-delta', id: 'answer', delta: 'Done' },
                    { type: 'text-end', id: 'answer' },
                    { type: 'finish' },
                  ];
            return Promise.resolve(
              new Response(
                chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') +
                  'data: [DONE]\n\n',
                {
                  headers: {
                    'content-type': 'text/event-stream',
                    'x-vercel-ai-ui-message-stream': 'v1',
                  },
                }
              )
            );
          },
        }),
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
      if (!automatic) {
        expect(requests).toHaveLength(1);
        await chat.sendMessage();
      }
      await continued;
      expect(chat.error).toBeUndefined();
      expect(requests).toHaveLength(2);
      expect(urls).toEqual(['https://api.test/chat', 'https://api.test/chat']);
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
      expect(chat.messages.at(-1)?.parts).toContainEqual({
        type: 'text',
        text: 'Done',
        state: 'done',
      });
    }
  );
});
