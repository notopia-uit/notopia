import type { MyEditor } from '@blocknote/core';
import type { NoteWorkspaceTreeFolder } from '@notopia-uit/api-gen';

import {
  download,
  markdown,
  relativePath,
  safeName,
  transformBlocks,
  uniqueName,
  type ExportBlock,
} from './common';

type NoteEntry = { id: string; name: string; path: string };

const ZIP32_MAX_ENTRIES = 0xfffe;
const ZIP32_MAX_BYTES = 0xfffffffe;

function assertZipEntryCount(count: number): void {
  if (count > ZIP32_MAX_ENTRIES) {
    throw new Error('This workspace has too many files and folders for a browser ZIP.');
  }
}

export function planTree(root: NoteWorkspaceTreeFolder): { notes: NoteEntry[]; folders: string[] } {
  const notes: NoteEntry[] = [];
  const folders: string[] = [];
  const stack = [{ folder: root, path: '' }];
  while (stack.length) {
    const { folder, path } = stack.pop()!;
    const used = new Set<string>(path ? [] : ['attachments']);
    for (const child of folder.children) {
      const name = uniqueName(child.name, used);
      const childPath = `${path}${name}/`;
      folders.push(childPath);
      stack.push({ folder: child, path: childPath });
    }
    for (const note of folder.notes) {
      notes.push({
        id: note.id,
        name: note.name,
        path: `${path}${uniqueName(note.name, used, '.md')}`,
      });
    }
  }
  return { notes, folders };
}

export function trustedAttachment(value: string, base: string): string | undefined {
  try {
    const root = new URL(base);
    const url = new URL(value);
    if (
      !['https:', 'http:'].includes(root.protocol) ||
      url.origin !== root.origin ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return;
    const prefix = `${root.pathname.replace(/\/+$/, '')}/`;
    if (!url.pathname.startsWith(prefix)) return;
    const key = url.pathname.slice(prefix.length);
    const parts = key.split('/');
    if (parts.length !== 2) return;
    const [id, file] = parts.map(decodeURIComponent);
    const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
    if (
      !new RegExp(`^${uuid}$`, 'i').test(id) ||
      !new RegExp(`^${uuid}-.+$`, 'i').test(file) ||
      /[/\\\x00-\x1f]/.test(file)
    )
      return;
    return url.href;
  } catch {
    return;
  }
}

async function retry<T>(action: () => Promise<T>, signal: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      return await action();
    } catch (error) {
      signal.throwIfAborted();
      const status = (error as { status?: number })?.status;
      if (attempt || (status !== undefined && status !== 0 && status !== 429 && status < 500))
        throw error;
    }
  }
}

function failed(status: number, message?: string): Error {
  return Object.assign(new Error(message || `HTTP ${status}`), { status });
}

export function failedBatchPath(error: unknown, batch: NoteEntry[]): string | undefined {
  const message = error instanceof Error ? error.message : '';
  const match =
    /^Note ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}) is unavailable$/i.exec(
      message
    );
  return match
    ? batch.find((note) => note.id.toLowerCase() === match[1].toLowerCase())?.path
    : undefined;
}

export function exportedNoteLink(
  value: string,
  origin: string,
  workspaceId: string,
  currentPath: string,
  byId: Map<string, NoteEntry>
): string | undefined {
  try {
    const url = new URL(value, origin);
    if (
      url.origin !== origin ||
      url.username ||
      url.password ||
      url.href.includes('?') ||
      url.href.includes('#')
    )
      return;
    const prefix = `/workspace/${encodeURIComponent(workspaceId)}/note/`;
    if (!url.pathname.startsWith(prefix)) return;
    const id = url.pathname.slice(prefix.length);
    const target = byId.get(id);
    return target ? relativePath(currentPath, target.path) : undefined;
  } catch {
    return;
  }
}

export async function exportWorkspace({
  workspaceId,
  workspaceName,
  signal,
  onProgress,
}: {
  workspaceId: string;
  workspaceName: string;
  signal: AbortSignal;
  onProgress: (message: string) => void;
}): Promise<void> {
  signal.throwIfAborted();
  const [{ getWorkspaceTree, getWorkspaceExportContent }, { BlockNoteEditor }, { zip, strToU8 }] =
    await Promise.all([
      import('@notopia-uit/api-gen'),
      import('@blocknote/core'),
      import('fflate'),
    ]);
  onProgress('Loading workspace tree');
  const tree = await retry(async () => {
    const result = await getWorkspaceTree({ path: { workspaceId }, signal });
    if (!result.data) throw failed(result.response?.status ?? 0);
    return result.data;
  }, signal);
  const { notes, folders } = planTree(tree);
  assertZipEntryCount(notes.length + folders.length);
  const byId = new Map(notes.map((note) => [note.id, note]));
  const files: Record<string, Uint8Array> = {};
  for (const folder of folders) files[folder] = new Uint8Array();
  const attachments = new Map<string, string>();
  const attachmentNames = new Set<string>();
  const editor = BlockNoteEditor.create() as unknown as MyEditor;
  for (let offset = 0; offset < notes.length; offset += 16) {
    signal.throwIfAborted();
    const batch = notes.slice(offset, offset + 16);
    onProgress(`Loading notes ${offset + 1}–${offset + batch.length} of ${notes.length}`);
    let result;
    try {
      result = await retry(async () => {
        const response = await getWorkspaceExportContent({
          path: { workspaceId },
          body: { noteIds: batch.map((note) => note.id) },
          signal,
        });
        if (!response.data) {
          const error = response.error as { message?: unknown } | undefined;
          throw failed(
            response.response?.status ?? 0,
            typeof error?.message === 'string' ? error.message : undefined
          );
        }
        return response.data;
      }, signal);
    } catch (error) {
      signal.throwIfAborted();
      const path = failedBatchPath(error, batch);
      throw new Error(
        `Could not load ${path ? `note: ${path}` : `notes: ${batch.map((note) => note.path).join(', ')}`}`,
        {
          cause: error,
        }
      );
    }
    const contents = new Map(result.notes.map((note) => [note.noteId, note.content]));
    for (const note of batch) {
      if (!contents.has(note.id)) throw new Error(`Missing exported content for ${note.path}`);
      try {
        const blocks = (contents.get(note.id) || []) as ExportBlock[];
        const transformed = transformBlocks(
          blocks,
          (id) => {
            const target = byId.get(id);
            return {
              label: target?.name || id,
              href: target
                ? relativePath(note.path, target.path)
                : new URL(
                    `/workspace/${encodeURIComponent(workspaceId)}/note/${encodeURIComponent(id)}`,
                    window.location.origin
                  ).href,
            };
          },
          (url) => {
            const trusted = trustedAttachment(url, result.attachmentBaseUrl);
            if (!trusted) return url;
            let path = attachments.get(trusted);
            if (!path) {
              const filename = decodeURIComponent(new URL(trusted).pathname.split('/').pop()!);
              const dot = filename.lastIndexOf('.');
              const extension =
                dot > 0 && new TextEncoder().encode(filename.slice(dot)).length <= 64
                  ? filename.slice(dot)
                  : '';
              path = `attachments/${uniqueName(extension ? filename.slice(0, dot) : filename, attachmentNames, extension)}`;
              attachments.set(trusted, path);
            }
            return relativePath(note.path, path);
          },
          (url) => exportedNoteLink(url, window.location.origin, workspaceId, note.path, byId)
        );
        files[note.path] = strToU8(blocks.length ? markdown(editor, transformed) : '');
      } catch (error) {
        throw new Error(`Could not serialize note: ${note.path}`, { cause: error });
      }
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  assertZipEntryCount(notes.length + folders.length + attachments.size);
  for (const [url, path] of attachments) {
    signal.throwIfAborted();
    onProgress(`Downloading ${path}`);
    try {
      files[path] = await retry(async () => {
        const response = await fetch(url, {
          signal,
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          redirect: 'error',
        });
        if (!response.ok) throw failed(response.status);
        return new Uint8Array(await response.arrayBuffer());
      }, signal);
    } catch (error) {
      signal.throwIfAborted();
      throw new Error(`Could not download attachment ${path}`, { cause: error });
    }
  }
  onProgress('Preparing ZIP');
  const archive = await new Promise<Uint8Array>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => {
      terminate();
      reject(signal.reason);
    };
    const terminate = zip(files, (error, data) => {
      signal.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve(data);
    });
    signal.addEventListener('abort', abort, { once: true });
  });
  signal.throwIfAborted();
  if (archive.byteLength > ZIP32_MAX_BYTES) {
    throw new Error('This workspace is too large for a browser ZIP.');
  }
  download(archive as BlobPart, `${safeName(workspaceName, '.zip')}.zip`, 'application/zip');
}
