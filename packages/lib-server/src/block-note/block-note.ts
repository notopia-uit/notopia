import { BlockNoteSchema, createBlockSpec, createInlineContentSpec } from '@blocknote/core';

import { createReferenceSpec } from './reference';
import { createTagSpec } from './tag';

export function createSchema() {
  return BlockNoteSchema.create().extend({
    // Match the browser's math nodes while keeping LaTeX available for headless exports.
    blockSpecs: {
      mathBlock: createBlockSpec(
        { type: 'mathBlock', propSchema: {}, content: 'plain' },
        {
          meta: { code: true },
          render: () => {
            const dom = document.createElement('pre');
            const contentDOM = dom.appendChild(document.createElement('code'));
            return { dom, contentDOM };
          },
        }
      )(),
    },
    inlineContentSpecs: {
      math: createInlineContentSpec(
        { type: 'math' as const, propSchema: {}, content: 'plain' },
        {
          meta: { code: true },
          render: () => {
            const dom = document.createElement('code');
            return { dom, contentDOM: dom };
          },
        }
      ),
      reference: createReferenceSpec(),
      tag: createTagSpec(),
    },
  });
}
