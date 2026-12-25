import { createHash, randomUUID } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import { createAssistantTools } from '../src/ai/tools/assistant-tools';
import { createCustomTools } from '../src/ai/tools/custom-tools';
import { createToolContext } from '../src/ai/tools/tool-context';
import { historyToolInputs, toolRegistry } from '../src/ai/tools/tool-registry';
import { SearchService } from '../src/search/search.service';

const workspaceId = randomUUID();
const noteId = randomUUID();
const otherId = randomUUID();
const version = 'a'.repeat(64);

function setup(content = 'Hello 🌍. Hello again.') {
  const abort = new AbortController();
  const noteClient = {
    getNote: vi.fn(({ noteId: id }) => Promise.resolve({ id, name: 'Note', tags: [] })),
    getNoteWorkspace: vi.fn().mockResolvedValue({ id: workspaceId }),
  };
  const search = {
    readIndexedNoteContent: vi.fn().mockResolvedValue({
      noteId,
      name: 'Note',
      content,
      truncated: false,
      source: 'committed-search-index',
      mayBeStale: true,
    }),
    readIndexedNoteSnapshot: vi.fn().mockResolvedValue({
      noteId,
      name: 'Note',
      content,
      sourceVersion: version,
      source: 'committed-search-index',
      mayBeStale: true,
    }),
  };
  const authorization = {
    canRead: vi.fn().mockResolvedValue(true),
    permissions: vi.fn().mockResolvedValue({ canRead: true, canWrite: false, canDelete: false }),
  };
  const deps = {
    userId: 'user',
    workspaceId,
    abortSignal: abort.signal,
    noteClient,
    search,
    authorization,
  } as unknown as Parameters<typeof createToolContext>[0];
  const tools = createAssistantTools(deps);
  const run = (name: keyof typeof tools, input: unknown) =>
    (tools[name].execute as any)(input, { toolCallId: name, messages: [] });
  return { deps, tools, run, noteClient, search, authorization, abort };
}

describe('assistant retrieval tools', () => {
  it('adds six assistant tools without changing editor factories or workspace discovery', () => {
    const h = setup();
    const editor = createCustomTools(h.deps);
    expect(Object.keys(h.tools)).toHaveLength(10);
    expect(Object.keys(editor)).toHaveLength(5);
    expect(h.tools).not.toHaveProperty('listWorkspaces');
    expect(editor).not.toHaveProperty('batchGetNotes');
    expect(editor).not.toHaveProperty('getWorkspaceTree');
  });

  it('derives history eligibility from the same registration without enabling browser tools', () => {
    const h = setup();
    for (const name of Object.keys(h.tools)) {
      expect(historyToolInputs.has(name)).toBe(true);
      expect(historyToolInputs.get(name)).toBeDefined();
    }
    expect(historyToolInputs.has('listWorkspaces')).toBe(false);
    expect(historyToolInputs.has('applyDocumentOperations')).toBe(true);
    expect(historyToolInputs.get('applyDocumentOperations')).toBeUndefined();
    expect(historyToolInputs.has('moveNote')).toBe(true);
    expect(h.tools).not.toHaveProperty('moveNote');
    expect(h.tools).not.toHaveProperty('openNoteForEditing');
    expect(createCustomTools(h.deps)).not.toHaveProperty('moveNote');
    expect(h.noteClient.getNote).not.toHaveBeenCalled();
    expect(h.authorization.canRead).not.toHaveBeenCalled();
  });

  it('reuses live schemas and defaults while keeping saved input validation strict', () => {
    const h = setup();
    const live = toolRegistry.searchNotes.create.inputSchema;
    expect(h.tools.searchNotes.inputSchema).toBe(live);
    expect(live.parse({ query: 'hello', unexpected: true })).toEqual({
      query: 'hello',
      limit: 5,
    });
    const saved = historyToolInputs.get('searchNotes')!;
    expect(saved.safeParse({ query: 'hello' }).success).toBe(true);
    expect(saved.safeParse({ query: 'hello', unexpected: true }).success).toBe(false);
    expect(saved.safeParse({ query: 'hello', limit: 21 }).success).toBe(false);
    expect(
      historyToolInputs.get('batchGetNotes')!.safeParse({
        noteIds: [noteId, noteId],
      }).success
    ).toBe(false);
    expect(historyToolInputs.has('__proto__')).toBe(false);
    expect(historyToolInputs.has('toString')).toBe(false);
  });

  it('returns ordered batch metadata with explicit missing notes', async () => {
    const h = setup();
    h.noteClient.getNote.mockResolvedValueOnce(null as any);
    const result = await h.run('batchGetNotes', { noteIds: [otherId, noteId] });
    expect(result).toEqual([
      { noteId: otherId, note: null },
      { noteId, note: expect.objectContaining({ id: noteId }) },
    ]);
    expect(h.noteClient.getNote).toHaveBeenCalledWith({ userId: 'user', noteId });
    expect(h.noteClient.getNoteWorkspace).toHaveBeenCalledTimes(1);
  });

  it('shares a 30,000-character batch budget and marks partial content', async () => {
    const h = setup('x'.repeat(20000));
    const notes = await h.run('batchReadIndexedNotes', { noteIds: [noteId, otherId] });
    expect(notes.map((entry: any) => entry.document.content.length)).toEqual([15000, 15000]);
    expect(notes.every((entry: any) => entry.document.truncated)).toBe(true);
    expect(h.search.readIndexedNoteContent).toHaveBeenCalledWith(noteId, workspaceId);
    h.search.readIndexedNoteContent.mockResolvedValueOnce(null as any);
    expect(await h.run('batchReadIndexedNotes', { noteIds: [noteId] })).toEqual([
      { noteId, document: null },
    ]);
  });

  it('reads beyond the old 20,000-character cap with source-bound UTF-16 offsets', async () => {
    const h = setup(`${'x'.repeat(20000)}🌍end`);
    expect(
      await h.run('readIndexedNoteContentRange', {
        noteId,
        offset: 20000,
        limit: 2,
        sourceVersion: version,
      })
    ).toMatchObject({
      content: '🌍',
      offset: 20000,
      totalLength: 20005,
      nextOffset: 20002,
      sourceVersion: version,
      mayBeStale: true,
      offsetUnit: 'utf-16-code-units',
    });
    expect(
      await h.run('readIndexedNoteContentRange', {
        noteId,
        offset: 20005,
        limit: 10,
      })
    ).toMatchObject({ content: '', nextOffset: null });
    await expect(
      h.run('readIndexedNoteContentRange', {
        noteId,
        offset: 0,
        limit: 10,
        sourceVersion: 'b'.repeat(64),
      })
    ).rejects.toThrow('Indexed content changed');
    await expect(
      h.run('readIndexedNoteContentRange', {
        noteId,
        offset: 20006,
        limit: 10,
      })
    ).rejects.toThrow('Offset is beyond');
  });

  it('finds literal non-overlapping matches with bounded excerpts and continuation flags', async () => {
    const h = setup(`🌍 ${'a.* '.repeat(30)}`);
    const result = await h.run('findInIndexedNote', { noteId, text: 'a.*', maxMatches: 2 });
    expect(result.matches.map((match: any) => match.offset)).toEqual([3, 7]);
    expect(result).toMatchObject({
      moreMatches: true,
      scanTruncated: false,
      sourceVersion: version,
    });
    expect(result.matches.every((match: any) => match.excerpt.length <= 203)).toBe(true);
    const long = setup(`${'x'.repeat(1000000)}needle`);
    expect(
      await long.run('findInIndexedNote', { noteId, text: 'needle', maxMatches: 20 })
    ).toMatchObject({ matches: [], scanTruncated: true, scannedLength: 1000000 });
  });

  it('reads only active workspace capabilities and rejects a revoked second permission check', async () => {
    const h = setup();
    expect(await h.run('getWorkspaceContext', {})).toEqual({
      workspaceId,
      canRead: true,
      canWrite: false,
      canDelete: false,
    });
    expect(h.authorization.permissions).toHaveBeenCalledWith('user', workspaceId);
    h.authorization.permissions.mockResolvedValueOnce({
      canRead: false,
      canWrite: false,
      canDelete: false,
    });
    await expect(h.run('getWorkspaceContext', {})).rejects.toThrow('Workspace access denied');
  });

  it.each(['batchReadIndexedNotes', 'readIndexedNoteContentRange', 'findInIndexedNote'] as const)(
    '%s checks live note ownership before reading indexed content',
    async (name) => {
      const h = setup();
      h.noteClient.getNoteWorkspace.mockResolvedValue({ id: randomUUID() });
      await expect(
        h.run(name, {
          noteIds: [noteId],
          noteId,
          offset: 0,
          limit: 10,
          text: 'Hello',
          maxMatches: 1,
        })
      ).rejects.toThrow('outside this workspace');
      expect(h.search.readIndexedNoteContent).not.toHaveBeenCalled();
      expect(h.search.readIndexedNoteSnapshot).not.toHaveBeenCalled();
    }
  );

  it('does not read indexed content for missing notes and stops batches on cancellation', async () => {
    const h = setup();
    h.noteClient.getNote.mockResolvedValueOnce(null as any);
    expect(await h.run('findInIndexedNote', { noteId, text: 'Hello', maxMatches: 1 })).toBeNull();
    expect(h.search.readIndexedNoteSnapshot).not.toHaveBeenCalled();
    h.noteClient.getNote.mockImplementationOnce(({ noteId: id }) => {
      h.abort.abort();
      return Promise.resolve({ id, name: 'Note', tags: [] });
    });
    await expect(h.run('batchGetNotes', { noteIds: [noteId, otherId] })).rejects.toThrow();
    expect(h.noteClient.getNote).toHaveBeenCalledTimes(2);
  });

  it('rejects duplicate or oversized batches and unbounded literal search at the schema boundary', () => {
    const h = setup();
    for (const name of ['batchGetNotes', 'batchReadIndexedNotes'] as const) {
      const schema = h.tools[name].inputSchema as any;
      expect(schema.safeParse({ noteIds: [noteId, noteId] }).success).toBe(false);
      expect(
        schema.safeParse({ noteIds: Array.from({ length: 11 }, () => randomUUID()) }).success
      ).toBe(false);
    }
    expect(
      (h.tools.findInIndexedNote.inputSchema as any).safeParse({ noteId, text: '' }).success
    ).toBe(false);
    expect(
      (h.tools.readIndexedNoteContentRange.inputSchema as any).safeParse({
        noteId,
        offset: -1,
        limit: 20001,
      }).success
    ).toBe(false);
  });
});

describe('indexed note snapshots', () => {
  function setupSearch(document: Record<string, unknown> | null) {
    const getDocument = vi.fn().mockResolvedValue(document);
    const search = Object.create(SearchService.prototype) as SearchService;
    Object.assign(search, { meili: { index: vi.fn().mockReturnValue({ getDocument }) } });
    return { search, getDocument };
  }

  it('preserves existing truncated reads and versions the complete indexed content', async () => {
    const content = 'x'.repeat(25000);
    const h = setupSearch({ workspaceId, plainTextContent: content, name: 'Note' });
    expect(await h.search.readIndexedNoteSnapshot(noteId, workspaceId)).toMatchObject({
      content,
      sourceVersion: createHash('sha256').update(content).digest('hex'),
      mayBeStale: true,
    });
    expect(await h.search.readIndexedNoteContent(noteId, workspaceId)).toMatchObject({
      content: content.slice(0, 20000),
      truncated: true,
    });
    h.getDocument.mockResolvedValue({ workspaceId, plainTextContent: 'changed' });
    expect((await h.search.readIndexedNoteSnapshot(noteId, workspaceId))?.sourceVersion).not.toBe(
      createHash('sha256').update(content).digest('hex')
    );
  });

  it.each([{ workspaceId: randomUUID() }, { workspaceId, trashed: true }])(
    'does not return foreign or trashed indexed content',
    async (document) => {
      const h = setupSearch(document);
      expect(await h.search.readIndexedNoteSnapshot(noteId, workspaceId)).toBeNull();
    }
  );

  it('sanitizes provider failures', async () => {
    const h = setupSearch({});
    h.getDocument.mockRejectedValue(new Error('private provider details'));
    await expect(h.search.readIndexedNoteSnapshot(noteId, workspaceId)).rejects.toThrow(
      'Indexed note content is unavailable.'
    );
  });
});
