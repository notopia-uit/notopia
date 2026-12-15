import type { UIMessageChunk } from 'ai';

import type { PendingClientCall } from '../assistant-task.types';
import { openNoteInput } from '../tools/browser/open-note-for-editing';

export class BrowserHandoff {
  readonly calls: PendingClientCall[] = [];
  private readonly hidden = new Set<string>();

  constructor(
    public target: string | undefined,
    private readonly authorize: (noteId: string, currentTarget?: string) => Promise<string>
  ) {}

  async collect(chunk: UIMessageChunk): Promise<boolean> {
    if (chunk.type === 'tool-input-start' && chunk.toolName === 'openNoteForEditing') {
      this.hidden.add(chunk.toolCallId);
      return true;
    }
    if (chunk.type === 'tool-input-delta' && this.hidden.has(chunk.toolCallId)) return true;
    if (chunk.type !== 'tool-input-available') return false;
    if (chunk.toolName === 'openNoteForEditing') {
      if (this.calls.length) throw new Error('Only one target handoff is allowed per step');
      const input = openNoteInput.parse(chunk.input);
      this.target = await this.authorize(input.noteId, this.target);
      this.calls.push({ toolCallId: chunk.toolCallId, toolName: chunk.toolName, input });
    } else if (chunk.toolName === 'applyDocumentOperations') {
      if (!this.target) throw new Error('No authorized editing target');
      this.calls.push({
        toolCallId: chunk.toolCallId,
        toolName: chunk.toolName,
        input: chunk.input,
      });
    }
    return false;
  }
}
