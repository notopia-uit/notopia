'use client';

import { Chat, useChat } from '@ai-sdk/react';
import type { MyEditor } from '@blocknote/core';
import type { UIMessage } from 'ai';
import { useEffect, useState } from 'react';

import { useAiApiUrl } from '../contexts/ai-context';
import {
  AssistantEditorSession,
  type AssistantTarget,
} from '../lib/assistant/editor/editor-session';
import { AssistantRunner, type AssistantRunState } from '../lib/assistant/runner';
import { cancelAssistantTask, createAssistantTransport } from '../lib/assistant/transport';

export interface AssistantChatOptions {
  sessionId: string;
  messages: UIMessage[];
}

export function useAssistantChat(workspaceId: string, options?: AssistantChatOptions) {
  const api = useAiApiUrl();
  const [target, setTarget] = useState<AssistantTarget | null>(null);
  const [state, setState] = useState<AssistantRunState>({ busy: false, review: false });
  const [controller] = useState(() => {
    const session = new AssistantEditorSession<MyEditor>(setTarget);
    const chat = new Chat<UIMessage>({
      id: options?.sessionId ?? `workspace-assistant-${workspaceId}`,
      messages: options?.messages,
      transport: createAssistantTransport(
        api,
        workspaceId,
        options?.sessionId,
        (messages, sessionId) => runner.approvalRequest(messages, sessionId)
      ),
      sendAutomaticallyWhen: ({ messages }) => runner.shouldSendApproval(messages),
      onData: (part) => runner.onData(part),
      onFinish: (result) => runner.onFinish(result),
      onError: (error) => runner.onError(error),
    });
    const runner = new AssistantRunner({
      chat,
      session,
      bridge: async (editor) => {
        const { AssistantAiBridge } = await import('../lib/assistant/editor/blocknote-bridge');
        return new AssistantAiBridge(editor);
      },
      cancel: (taskId, task) => {
        if (!task?.sessionId || !task.runId || (options && task.sessionId !== options.sessionId))
          return Promise.reject(new Error('The live assistant run is missing.'));
        return cancelAssistantTask(api, workspaceId, taskId, {
          sessionId: task.sessionId,
          runId: task.runId,
        });
      },
      onChange: setState,
    });
    return {
      chat,
      session,
      runner,
      hydrate(messages: UIMessage[]) {
        if (!runner.state.busy && !runner.state.review) chat.messages = messages;
      },
    };
  });
  const chatState = useChat({ chat: controller.chat });
  const saved = options?.messages;
  useEffect(() => {
    if (saved) controller.hydrate(saved);
  }, [controller, saved]);
  useEffect(() => {
    controller.runner.activate();
    return () => {
      void controller.runner.dispose();
    };
  }, [controller]);
  return { ...controller, ...state, target, messages: chatState.messages };
}
