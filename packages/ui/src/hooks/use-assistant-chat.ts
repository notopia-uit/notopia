'use client';

import { Chat, useChat } from '@ai-sdk/react';
import type { MyEditor } from '@blocknote/core';
import type { UIMessage } from 'ai';
import { useEffect, useRef, useState } from 'react';

import { useAiApiUrl } from '../contexts/ai-context';
import { AssistantRunner, type AssistantRunState } from '../lib/assistant-runner';
import { AssistantEditorSession, type AssistantTarget } from '../lib/assistant-session';
import { cancelAssistantTask, createAssistantTransport } from '../lib/assistant-transport';
import { useAssistantMoveTool } from './use-assistant-move-tool';

export interface AssistantChatOptions {
  sessionId: string;
  messages: UIMessage[];
}

export function useAssistantChat(workspaceId: string, options?: AssistantChatOptions) {
  const api = useAiApiUrl();
  const moveNote = useAssistantMoveTool(workspaceId);
  const moveNoteRef = useRef(moveNote);
  moveNoteRef.current = moveNote;
  const [target, setTarget] = useState<AssistantTarget | null>(null);
  const [state, setState] = useState<AssistantRunState>({ busy: false, review: false });
  const [controller] = useState(() => {
    const session = new AssistantEditorSession<MyEditor>(setTarget);
    const chat = new Chat<UIMessage>({
      id: options?.sessionId ?? `workspace-assistant-${workspaceId}`,
      messages: options?.messages,
      transport: createAssistantTransport(api, workspaceId, options?.sessionId),
      sendAutomaticallyWhen: () => false,
      onData: (part) => runner.onData(part),
    });
    const runner = new AssistantRunner({
      chat,
      session,
      bridge: async (editor) => {
        const { AssistantAiBridge } = await import('../lib/assistant-ai');
        return new AssistantAiBridge(editor);
      },
      moveNote: (call, signal) => moveNoteRef.current(call, signal),
      cancel: (taskId, task) => {
        if (!options) return cancelAssistantTask(api, workspaceId, taskId);
        if (task?.sessionId !== options.sessionId || !task.runId)
          return Promise.reject(new Error('The live assistant run is missing.'));
        return cancelAssistantTask(api, workspaceId, taskId, {
          sessionId: options.sessionId,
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
