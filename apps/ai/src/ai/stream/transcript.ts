import { readUIMessageStream, type UIMessage, type UIMessageChunk } from 'ai';

export class AssistantTranscript {
  messages: UIMessage[] = [];
  error?: unknown;
  failed = false;

  constructor(
    private readonly previous: UIMessage[],
    private readonly continuedMessage?: UIMessage
  ) {}

  complete(recorded: UIMessage[], isAborted: boolean) {
    this.messages = this.continuedMessage ? recorded : [...this.previous, ...recorded];
    this.failed ||= isAborted;
  }

  async record(
    stream: ReadableStream<UIMessageChunk>,
    checkpoint: (messages: UIMessage[]) => Promise<void>,
    abort: AbortController
  ) {
    try {
      let savedBytes = 0;
      let savedAt = 0;
      let toolStates = '';
      for await (const message of readUIMessageStream({
        stream,
        ...(this.continuedMessage && { message: structuredClone(this.continuedMessage) }),
        onError: () => {
          this.failed = true;
        },
      })) {
        this.messages = [
          ...(this.continuedMessage ? this.previous.slice(0, -1) : this.previous),
          structuredClone(message),
        ];
        const bytes = JSON.stringify(message).length;
        const states = message.parts
          .filter((part) => 'state' in part && part.state !== 'input-streaming')
          .map((part) => ('toolCallId' in part ? `${part.toolCallId}:${part.state}` : ''))
          .join(',');
        if (bytes - savedBytes >= 8192 || Date.now() - savedAt >= 1000 || states !== toolStates) {
          await checkpoint(this.messages);
          savedBytes = bytes;
          savedAt = Date.now();
          toolStates = states;
        }
      }
      await checkpoint(this.messages);
    } catch (error) {
      this.error = error;
      abort.abort(error);
    }
  }
}
