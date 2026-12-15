import { describe, expect, it, vi } from 'vitest';

import type { ToolDefinitions } from '../src/ai/chat-request.dto';
import { authorizeEditingTarget } from '../src/ai/tools/authorize-editing-target';
import {
  createAssistantTools,
  createGeneralChatTools,
  createReadTools,
} from '../src/ai/tools/create-tools';
import type { ToolContext } from '../src/ai/tools/tool-context';

function setup() {
  const abort = new AbortController();
  const deps = {
    userId: 'trusted-user',
    workspaceId: 'trusted-workspace',
    abortSignal: abort.signal,
    authorization: {
      canRead: vi.fn().mockResolvedValue(true),
      permissions: vi.fn().mockResolvedValue({ canRead: true, canWrite: true }),
      getUserWorkspaces: vi.fn().mockResolvedValue([]),
    },
    noteClient: {
      getNote: vi
        .fn()
        .mockImplementation(({ noteId }) =>
          Promise.resolve(noteId === 'trashed' ? null : { id: noteId })
        ),
      getNoteWorkspace: vi.fn().mockResolvedValue({ id: 'trusted-workspace' }),
    },
    search: {
      searchNotes: vi.fn().mockResolvedValue([{ id: 'live' }, { id: 'trashed' }]),
      readIndexedNoteContent: vi.fn().mockResolvedValue({ content: 'committed' }),
    },
  };
  return { deps, abort, tools: createReadTools(deps as unknown as ToolContext) };
}
const options = { toolCallId: 'call', messages: [] };

describe('individual tool composition', () => {
  it('composes assistant tools once, gating document tools on write access and an editing target', () => {
    const { deps } = setup();
    const context = deps as unknown as ToolContext;
    const toolDefinitions: ToolDefinitions = {
      applyDocumentOperations: {
        inputSchema: { type: 'object' },
        outputSchema: { type: 'object' },
      },
    };
    const viewer = createAssistantTools(context, {
      canWrite: false,
      targetNoteId: 'live',
      toolDefinitions,
    });
    expect(Object.keys(viewer)).toEqual(Object.keys(createReadTools(context)));
    const beforeOpening = createAssistantTools(context, { canWrite: true, toolDefinitions });
    expect(beforeOpening).toHaveProperty('openNoteForEditing');
    expect(beforeOpening).not.toHaveProperty('applyDocumentOperations');
    const editing = createAssistantTools(context, {
      canWrite: true,
      targetNoteId: 'live',
      toolDefinitions,
    });
    expect(editing).toHaveProperty('openNoteForEditing');
    expect(editing).toHaveProperty('applyDocumentOperations');
    expect(editing.applyDocumentOperations.execute).toBeUndefined();
    expect(editing).not.toHaveProperty('listWorkspaces');
  });
  it('rejects supplied tool names that could replace server or browser tools', () => {
    const { deps } = setup();
    for (const name of ['getNote', 'openNoteForEditing', 'unknown']) {
      expect(() =>
        createAssistantTools(deps as unknown as ToolContext, {
          canWrite: true,
          targetNoteId: 'live',
          toolDefinitions: {
            [name]: { inputSchema: { type: 'object' }, outputSchema: {} },
          },
        })
      ).toThrow('Unsupported assistant document tool');
    }
  });
  it('keeps workspace discovery exclusive to general chat', () => {
    const { deps, tools } = setup();
    expect(Object.keys(tools)).toEqual([
      'searchNotes',
      'getNote',
      'getNoteWorkspace',
      'readIndexedNoteContent',
    ]);
    expect(createGeneralChatTools(deps as unknown as ToolContext)).toHaveProperty('listWorkspaces');
  });
  it('checks every search hit against live notes and fails closed on a workspace mismatch', async () => {
    const { deps, tools } = setup();
    expect(await tools.searchNotes.execute!({ query: 'q', limit: 5 }, options)).toEqual([
      { id: 'live' },
    ]);
    expect(deps.noteClient.getNote).toHaveBeenCalledWith({
      userId: 'trusted-user',
      noteId: 'trashed',
    });
    deps.noteClient.getNoteWorkspace.mockResolvedValue({ id: 'other' });
    await expect(tools.searchNotes.execute!({ query: 'q', limit: 5 }, options)).rejects.toThrow(
      'outside this workspace'
    );
  });
  it('rechecks revoked access before reading and opening, and stops aborted reads before I/O', async () => {
    const { deps, tools, abort } = setup();
    deps.authorization.canRead.mockResolvedValue(false);
    await expect(tools.getNote.execute!({ noteId: 'live' }, options)).rejects.toThrow(
      'access denied'
    );
    expect(deps.noteClient.getNote).not.toHaveBeenCalled();
    deps.authorization.permissions.mockResolvedValue({ canRead: false, canWrite: false });
    await expect(
      authorizeEditingTarget(deps as unknown as ToolContext, 'live')
    ).rejects.toMatchObject({ status: 403 });
    expect(deps.noteClient.getNote).not.toHaveBeenCalled();
    abort.abort();
    await expect(
      tools.readIndexedNoteContent.execute!({ noteId: 'live' }, options)
    ).rejects.toThrow();
    expect(deps.search.readIndexedNoteContent).not.toHaveBeenCalled();
  });
});
