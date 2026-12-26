import type { MyEditor } from '@blocknote/core';

export type ExportBlock = {
  type: string;
  props?: Record<string, unknown>;
  content?: unknown;
  children?: ExportBlock[];
  [key: string]: unknown;
};

export function safeName(value: string, suffix = ''): string {
  let name = value
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\x00-\x1f\x7f\ud800-\udfff]/gu, '_')
    .replace(/[. ]+$/g, '')
    .trim();
  if (!name || name === '.' || name === '..') name = 'Untitled';
  if (/^(con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?: *\.|$)/i.test(name))
    name = `_${name}`;
  const encoder = new TextEncoder();
  const limit = 255 - encoder.encode(suffix).length;
  let result = '';
  let size = 0;
  for (const char of name) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > limit) break;
    result += char;
    size += bytes;
  }
  return result.replace(/[. ]+$/g, '') || '_';
}

export function uniqueName(name: string, used: Set<string>, extension = ''): string {
  let suffix = extension;
  let candidate = `${safeName(name, suffix)}${suffix}`;
  for (let i = 2; used.has(candidate.toLowerCase()); i++) {
    suffix = ` (${i})${extension}`;
    candidate = `${safeName(name, suffix)}${suffix}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

export function relativePath(from: string, to: string): string {
  const left = from.split('/').slice(0, -1);
  const right = to.split('/');
  while (left.length && right.length && left[0] === right[0]) {
    left.shift();
    right.shift();
  }
  return [...left.map(() => '..'), ...right.map(encodeURIComponent)].join('/');
}

export function download(data: BlobPart, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function referenceIds(blocks: ExportBlock[]): Set<string> {
  const ids = new Set<string>();
  const visit = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) return value.forEach(visit);
    const node = value as Record<string, unknown>;
    if (
      node.type === 'reference' &&
      typeof (node.props as Record<string, unknown>)?.noteId === 'string'
    ) {
      ids.add((node.props as { noteId: string }).noteId);
    }
    Object.values(node).forEach(visit);
  };
  visit(blocks);
  return ids;
}

export function transformBlocks(
  blocks: ExportBlock[],
  reference: (id: string) => { href: string; label: string },
  attachment: (url: string) => string,
  link?: (url: string) => string | undefined
): ExportBlock[] {
  const transform = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(transform);
    if (!value || typeof value !== 'object') return value;
    const node = value as Record<string, unknown>;
    const props = node.props as Record<string, unknown> | undefined;
    if (node.type === 'reference' && typeof props?.noteId === 'string') {
      const target = reference(props.noteId);
      return {
        type: 'link',
        href: target.href,
        content: [{ type: 'text', text: `@${target.label}`, styles: {} }],
      };
    }
    if (node.type === 'tag' && typeof props?.tag === 'string') {
      return { type: 'text', text: `#${props.tag}`, styles: {} };
    }
    if (
      ['file', 'audio', 'video'].includes(String(node.type)) &&
      typeof props?.url === 'string' &&
      props.url
    ) {
      return {
        ...node,
        type: 'paragraph',
        props: {},
        content: [
          {
            type: 'link',
            href: attachment(props.url),
            content: [
              { type: 'text', text: String(props.name || props.caption || node.type), styles: {} },
            ],
          },
        ],
        children: transform(node.children),
      };
    }
    const result = Object.fromEntries(
      Object.entries(node).map(([key, item]) => [key, transform(item)])
    );
    if (node.type === 'image' && typeof props?.url === 'string') {
      result.props = { ...props, url: attachment(props.url) };
    }
    if (node.type === 'link' && typeof node.href === 'string') {
      result.href = link?.(node.href) ?? attachment(node.href);
    }
    return result;
  };
  return transform(blocks) as ExportBlock[];
}

export function markdown(editor: MyEditor, blocks: ExportBlock[]): string {
  return editor.blocksToMarkdownLossy(blocks as Parameters<MyEditor['blocksToMarkdownLossy']>[0]);
}
