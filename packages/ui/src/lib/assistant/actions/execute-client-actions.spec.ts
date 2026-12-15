import type { UIMessage } from 'ai';
import { describe, expect, it, vi } from 'vitest';

import { AssistantEditorSession } from '../editor/editor-session';
import { executeClientActions } from './execute-client-actions';

const message = (parts: UIMessage['parts']): UIMessage => ({
  id: 'live-response',
  role: 'assistant',
  parts,
});
const call = (toolCallId = 'open', input: unknown = { noteId: 'note' }) => ({
  type: 'tool-openNoteForEditing' as const,
  state: 'input-available' as const,
  toolCallId,
  input,
});

function setup() {
  const abort = new AbortController();
  let active = true;
  const session = new AssistantEditorSession<object>(() => {});
  const context = {
    signal: abort.signal,
    session,
    checkActive: () => {
      abort.signal.throwIfAborted();
      if (!active) throw new Error('Stale run');
    },
    prepareEditor: vi.fn().mockResolvedValue(undefined),
    submitOutput: vi.fn(),
  };
  return {
    context,
    abort,
    replace: () => {
      active = false;
    },
  };
}

describe('live client action dispatch', () => {
  it('reserves synchronously, waits for synchronization, and submits the exact result once', async () => {
    const { context } = setup();
    const reserved = new Set<string>();
    const response = message([call()]);
    const pending = executeClientActions(response, reserved, context);
    expect(reserved.has('open')).toBe(true);
    expect(context.submitOutput).not.toHaveBeenCalled();
    await expect(executeClientActions(response, reserved, context)).rejects.toThrow('Duplicate');
    context.session.ready(context.session.target!.sessionId, {});
    await pending;
    expect(context.prepareEditor).toHaveBeenCalledOnce();
    expect(context.submitOutput).toHaveBeenCalledExactlyOnceWith({
      tool: 'openNoteForEditing',
      toolCallId: 'open',
      output: { noteId: 'note', ready: true },
    });
  });

  it.each(['stop', 'replace'] as const)(
    'fences completion after %s during synchronization',
    async (event) => {
      const { context, abort, replace } = setup();
      const pending = executeClientActions(message([call()]), new Set(), context);
      const target = context.session.target!;
      if (event === 'stop') abort.abort();
      else {
        replace();
        context.session.ready(target.sessionId, {});
      }
      await expect(pending).rejects.toThrow();
      expect(context.prepareEditor).not.toHaveBeenCalled();
      expect(context.submitOutput).not.toHaveBeenCalled();
    }
  );

  it('fences a replaced run while the editor bridge is being prepared', async () => {
    const { context, replace } = setup();
    const preparation = Promise.withResolvers<void>();
    context.prepareEditor.mockReturnValue(preparation.promise);
    const pending = executeClientActions(message([call()]), new Set(), context);
    context.session.ready(context.session.target!.sessionId, {});
    await vi.waitFor(() => expect(context.prepareEditor).toHaveBeenCalledOnce());
    replace();
    preparation.resolve();
    await expect(pending).rejects.toThrow('Stale run');
    expect(context.submitOutput).not.toHaveBeenCalled();
  });

  it('rejects malformed, duplicate, and unexpected calls before opening an editor', async () => {
    for (const parts of [
      [call('one', { noteId: 1 })],
      [call('same'), call('same')],
      [{ ...call(), type: 'tool-unknown' as const }],
    ]) {
      const { context } = setup();
      await expect(executeClientActions(message(parts), new Set(), context)).rejects.toThrow();
      expect(context.session.target).toBeNull();
      expect(context.submitOutput).not.toHaveBeenCalled();
    }
  });

  it('leaves completed actions and BlockNote operations to their existing owners', async () => {
    const { context } = setup();
    await executeClientActions(
      message([
        { ...call(), state: 'output-available', output: { noteId: 'note', ready: true } },
        { ...call(), type: 'tool-applyDocumentOperations' },
      ]),
      new Set(),
      context
    );
    expect(context.session.target).toBeNull();
    expect(context.submitOutput).not.toHaveBeenCalled();
  });
});
