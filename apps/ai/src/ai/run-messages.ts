import type { UIMessage } from 'ai';

export function runMessages(task: { messages: UIMessage[]; promptId: string }) {
  const prompt = task.messages.findIndex(
    (message) => message.id === task.promptId && message.role === 'user'
  );
  return prompt < 0 ? [] : task.messages.slice(prompt + 1);
}
