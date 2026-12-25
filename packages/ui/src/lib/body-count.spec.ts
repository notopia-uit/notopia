import { describe, expect, it } from 'vitest';

import { countBody } from '../block-note/body-count';

type CountableBlock = Parameters<typeof countBody>[0][number];

function block(
  type: string,
  content: unknown = undefined,
  children: CountableBlock[] = [],
  props: Record<string, unknown> = {}
): CountableBlock {
  return { id: `${type}-block`, type, props, content, children } as unknown as CountableBlock;
}

function text(value: string, styles: Record<string, boolean> = {}) {
  return { type: 'text', text: value, styles };
}

function link(href: string, ...content: ReturnType<typeof text>[]) {
  return { type: 'link', href, content };
}

function tag(tagName: string) {
  return { type: 'tag', props: { tag: tagName }, content: undefined };
}

function reference(noteId: string) {
  return { type: 'reference', props: { noteId }, content: undefined };
}

describe('countBody', () => {
  it('returns zero for an empty note', () => {
    expect(countBody([])).toEqual({ words: 0, characters: 0 });
    expect(countBody([block('paragraph', [])])).toEqual({ words: 0, characters: 0 });
  });

  it('counts headings, paragraphs, and authored whitespace', () => {
    const blocks = [
      block('heading', [text('Section')], [], { level: 2 }),
      block('paragraph', [text('  hello\nworld  ')]),
    ];

    expect(countBody(blocks)).toEqual({ words: 3, characters: 22 });
  });

  it('keeps authored whitespace while returning no words for whitespace only', () => {
    expect(countBody([block('paragraph', [text('  \n\t ')])])).toEqual({
      words: 0,
      characters: 5,
    });
  });

  it('joins adjacent formatted runs and link labels before segmenting', () => {
    const blocks = [
      block('paragraph', [
        text('hel', { bold: true }),
        text('lo'),
        text(' '),
        text('wor'),
        link('https://example.com/a-long-url', text('ld', { italic: true })),
      ]),
    ];

    expect(countBody(blocks)).toEqual({ words: 2, characters: 11 });
  });

  it('supports text before, inside, and after a link in the same word', () => {
    const blocks = [
      block('paragraph', [text('not'), link('https://example.com', text('es')), text(' here')]),
    ];

    expect(countBody(blocks)).toEqual({ words: 2, characters: 10 });
  });

  it('counts unicode words and graphemes without splitting clusters', () => {
    const blocks = [
      block('paragraph', [text('café'), text(' '), text('e', { bold: true }), text('\u0301')]),
      block('paragraph', [text('👨‍👩‍👧‍👦 ok')]),
    ];

    expect(countBody(blocks)).toEqual({ words: 3, characters: 10 });
  });

  it('excludes tag and reference chips while keeping them as word boundaries', () => {
    const blocks = [
      block('paragraph', [
        text('foo'),
        tag('tag-label'),
        text('bar'),
        reference('note-id'),
        text('baz'),
      ]),
    ];

    expect(countBody(blocks)).toEqual({ words: 3, characters: 9 });
  });

  it('counts nested blocks and keeps block boundaries without adding separators', () => {
    const blocks = [
      block(
        'paragraph',
        [text('foo')],
        [block('bulletListItem', [text('bar')], [block('paragraph', [text('baz')])])]
      ),
      block('toggleListItem', [text('qux')]),
    ];

    expect(countBody(blocks)).toEqual({ words: 4, characters: 12 });
  });

  it('excludes attachment content and metadata but counts their children', () => {
    const blocks = ['audio', 'file', 'image', 'video'].map((type) =>
      block(type, [text('hidden content')], [block('paragraph', [text('child')])], {
        caption: 'hidden caption',
        name: 'hidden-name.txt',
        url: 'https://example.com/hidden',
      })
    );

    expect(countBody(blocks)).toEqual({ words: 4, characters: 20 });
  });

  it('counts table cells as separate segments in both cell shapes', () => {
    const blocks = [
      block('table', {
        type: 'tableContent',
        columnWidths: [100, 100],
        rows: [
          { cells: [[text('foo')], [text('bar')]] },
          {
            cells: [
              {
                type: 'tableCell',
                props: {},
                content: [text('baz')],
              },
              {
                type: 'tableCell',
                props: {},
                content: [text('qux')],
              },
            ],
          },
        ],
      }),
    ];

    expect(countBody(blocks)).toEqual({ words: 4, characters: 12 });
  });

  it('counts code block text and authored newlines', () => {
    const blocks = [
      block('codeBlock', [text('const'), text(' x = 1;\nreturn x;')], [], {
        language: 'typescript',
      }),
    ];

    expect(countBody(blocks)).toEqual({ words: 5, characters: 22 });
  });
});
