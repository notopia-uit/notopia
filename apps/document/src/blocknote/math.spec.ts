import { ServerBlockNoteEditor } from '@blocknote/server-util';
import { getDocument } from '@blocknote/server-util/dom';
import { createSchema } from '@notopia-uit/lib-server/block-note';

it('preserves standalone and table-cell LaTeX through Yjs and search export', async () => {
  const editor = ServerBlockNoteEditor.create({ schema: createSchema() }, getDocument());
  const latex = String.raw`O(n \log n)`;
  const doc = editor.blocksToYDoc([
    { type: 'mathBlock', content: 'E = mc^2' },
    {
      type: 'table',
      content: { type: 'tableContent', rows: [{ cells: [[{ type: 'math', content: latex }]] }] },
    },
  ]);
  const blocks = editor.yDocToBlocks(doc);
  expect(blocks[0]).toMatchObject({
    type: 'mathBlock',
    content: [{ type: 'text', text: 'E = mc^2' }],
  });
  expect(blocks[1]).toMatchObject({
    type: 'table',
    content: { rows: [{ cells: [{ content: [{ type: 'math', content: latex }] }] }] },
  });
  const markdown = await editor.blocksToMarkdownLossy(blocks);
  expect(markdown).toContain('E = mc^2');
  expect(markdown).toContain(latex);
});
