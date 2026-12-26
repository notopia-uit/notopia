import type { NoteWorkspaceTreeFolder } from '@notopia-uit/api-gen';
import { unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { relativePath, safeName, transformBlocks, uniqueName } from './common';
import { exportedNoteLink, failedBatchPath, planTree, trustedAttachment } from './workspace-export';

describe('workspace export paths', () => {
  it('rewrites only canonical same-workspace links to exported notes', () => {
    const origin = 'https://notopia.example';
    const byId = new Map([
      ['target', { id: 'target', name: 'Target', path: 'other/Target #1.md' }],
    ]);
    const rewrite = (url: string) =>
      exportedNoteLink(url, origin, 'workspace', 'folder/Source.md', byId);
    const canonical = `${origin}/workspace/workspace/note/target`;
    expect(rewrite(canonical)).toBe('../other/Target%20%231.md');
    expect(rewrite('/workspace/workspace/note/target')).toBe('../other/Target%20%231.md');
    for (const url of [
      'https://external.example/workspace/workspace/note/target',
      `${origin}/workspace/other/note/target`,
      `${canonical}/preview`,
      `${canonical}?view=other`,
      `${canonical}#section`,
      `${origin}/workspace/workspace/note/missing`,
    ])
      expect(rewrite(url)).toBeUndefined();
    const blocks = [
      {
        type: 'paragraph',
        content: [
          { type: 'link', href: canonical, content: [] },
          { type: 'link', href: 'https://storage.example/file', content: [] },
        ],
      },
    ];
    const result = transformBlocks(
      blocks,
      () => ({ href: '', label: '' }),
      () => 'attachment',
      rewrite
    );
    expect(result[0].content).toEqual([
      { type: 'link', href: '../other/Target%20%231.md', content: [] },
      { type: 'link', href: 'attachment', content: [] },
    ]);
  });
  it('caps UTF-8 segments without splitting Unicode, preserving suffixes and extensions', () => {
    const used = new Set<string>();
    const first = uniqueName('😀'.repeat(200), used, '.md');
    const second = uniqueName('😀'.repeat(200), used, '.md');
    expect(new TextEncoder().encode(first).length).toBeLessThanOrEqual(255);
    expect(new TextEncoder().encode(second).length).toBeLessThanOrEqual(255);
    expect(second.endsWith(' (2).md')).toBe(true);
    expect(first).not.toContain('�');
    expect(safeName('COM¹.txt')).toBe('_COM¹.txt');
    expect(safeName('con .txt')).toBe('_con .txt');
    expect(safeName('CONOUT$')).toBe('_CONOUT$');
    expect(
      new TextEncoder().encode(`${safeName('界'.repeat(200), '.zip')}.zip`).length
    ).toBeLessThanOrEqual(255);
  });

  it('maps only a safe unavailable-note message to a path from the batch', () => {
    const id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const batch = [{ id, name: 'Private', path: 'folder/Private.md' }];
    expect(failedBatchPath(new Error(`Note ${id} is unavailable`), batch)).toBe(
      'folder/Private.md'
    );
    expect(failedBatchPath(new Error(`Note ${id} is unavailable: secret`), batch)).toBeUndefined();
    expect(failedBatchPath(new Error('other failure'), batch)).toBeUndefined();
  });
  it('preserves empty folders and resolves collisions across file and folder names', () => {
    const tree = {
      children: [
        { name: 'attachments', children: [], notes: [] },
        { name: 'Report.md', children: [], notes: [] },
        { name: 'empty', children: [], notes: [] },
      ],
      notes: [
        { id: '1', name: 'report' },
        { id: '2', name: 'REPORT' },
      ],
    } as unknown as NoteWorkspaceTreeFolder;
    const plan = planTree(tree);
    expect(plan.folders).toEqual(['attachments (2)/', 'Report.md/', 'empty/']);
    expect(plan.notes.map((note) => note.path)).toEqual(['report (2).md', 'REPORT (3).md']);
    const entries = Object.fromEntries(plan.folders.map((path) => [path, new Uint8Array()]));
    expect(Object.keys(unzipSync(zipSync(entries)))).toEqual(plan.folders);
    expect(relativePath('a/b/n.md', 'a/other #.md')).toBe('../other%20%23.md');
  });

  it('only accepts exact storage prefix and uploaded key shape', () => {
    const base = 'https://storage.example/bucket/document-attachments/';
    const key =
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-7bbb-8bbb-bbbbbbbbbbbb-file.png';
    expect(trustedAttachment(base + key, base)).toBe(base + key);
    expect(
      trustedAttachment(`https://evil.example/bucket/document-attachments/${key}`, base)
    ).toBeUndefined();
    expect(
      trustedAttachment(`https://storage.example/bucket/document-attachments-evil/${key}`, base)
    ).toBeUndefined();
    expect(trustedAttachment(`${base}${key}?token=secret`, base)).toBeUndefined();
    expect(trustedAttachment(`${base}bad/file`, base)).toBeUndefined();
    expect(trustedAttachment(`${base}${key}%2Fescape`, base)).toBeUndefined();
  });

  it('rewrites media, tags and references without mutating source', () => {
    const blocks = [
      {
        type: 'paragraph',
        content: [
          { type: 'reference', props: { noteId: 'n' } },
          { type: 'tag', props: { tag: 'topic' } },
        ],
      },
      { type: 'audio', props: { url: 'https://storage/file', name: 'Sound' }, children: [] },
    ];
    const original = structuredClone(blocks);
    const transformed = transformBlocks(
      blocks,
      () => ({ href: '../note.md', label: 'Note' }),
      () => '../attachments/file'
    );
    expect(transformed[0].content).toEqual([
      { type: 'link', href: '../note.md', content: [{ type: 'text', text: '@Note', styles: {} }] },
      { type: 'text', text: '#topic', styles: {} },
    ]);
    expect(JSON.stringify(transformed[1])).toContain('../attachments/file');
    expect(blocks).toEqual(original);
  });
});
