import type { AssistantEditorSession } from '../editor/editor-session';

export interface ClientActionContext<Editor> {
  signal: AbortSignal;
  session: AssistantEditorSession<Editor>;
  checkActive(): void;
  prepareEditor(editor: Editor): Promise<void>;
  submitOutput(result: {
    tool: 'openNoteForEditing';
    toolCallId: string;
    output: { noteId: string; ready: true };
  }): void | PromiseLike<void>;
}

export interface ClientActionCall {
  toolCallId: string;
  input: unknown;
}
