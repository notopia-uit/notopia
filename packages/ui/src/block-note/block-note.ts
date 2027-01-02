import { BlockNoteSchema as OriginalBlockNoteSchema } from '@blocknote/core';
import { createReactInlineMathSpec, createReactMathBlockSpec } from '@blocknote/math-block';

import { createBlockNoteReferenceSpec } from './reference';
import { createBlockNoteTagSpec } from './tag';

export function createBlockNoteSchema(options: { apiUrl: string }) {
  return OriginalBlockNoteSchema.create().extend({
    blockSpecs: {
      mathBlock: createReactMathBlockSpec(),
    },
    inlineContentSpecs: {
      math: createReactInlineMathSpec(),
      reference: createBlockNoteReferenceSpec(options),
      tag: createBlockNoteTagSpec(),
    },
  });
}
