import type { Block, MySchema, TableContent } from '@blocknote/core';

type MyBlock = Block<
  MySchema['blockSchema'],
  MySchema['inlineContentSchema'],
  MySchema['styleSchema']
>;

type MyInlineContent = Extract<MyBlock['content'], readonly unknown[]>[number];

const ATTACHMENT_BLOCK_TYPES = new Set<MyBlock['type']>(['audio', 'file', 'image', 'video']);
const wordSegmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

interface BodyCount {
  words: number;
  characters: number;
}

function addInlineContent(
  content: readonly MyInlineContent[],
  flush: (segment: string) => void
): void {
  let text = '';
  const flushText = () => {
    if (text) flush(text);
    text = '';
  };

  for (const item of content) {
    if (item.type === 'text') {
      text += item.text;
    } else if (item.type === 'link') {
      for (const label of item.content) {
        text += label.text;
      }
    } else {
      flushText();
    }
  }

  flushText();
}

function addTableContent(
  content: TableContent<MySchema['inlineContentSchema'], MySchema['styleSchema']>,
  flush: (segment: string) => void
): void {
  for (const row of content.rows) {
    for (const cell of row.cells) {
      addInlineContent(Array.isArray(cell) ? cell : cell.content, flush);
    }
  }
}

function visitBlock(block: MyBlock, flush: (segment: string) => void): void {
  if (!ATTACHMENT_BLOCK_TYPES.has(block.type)) {
    if (Array.isArray(block.content)) {
      addInlineContent(block.content, flush);
    } else if (block.content?.type === 'tableContent') {
      addTableContent(block.content, flush);
    }
  }

  for (const child of block.children) {
    visitBlock(child, flush);
  }
}

export function countBody(blocks: readonly MyBlock[]): BodyCount {
  let words = 0;
  let characters = 0;

  const flush = (segment: string) => {
    for (const part of wordSegmenter.segment(segment)) {
      if (part.isWordLike) words += 1;
    }
    for (const grapheme of graphemeSegmenter.segment(segment)) {
      if (grapheme.segment) characters += 1;
    }
  };

  for (const block of blocks) {
    visitBlock(block, flush);
  }

  return { words, characters };
}
