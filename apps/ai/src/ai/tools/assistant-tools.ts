import { createBatchGetNotes } from './batch-get-notes';
import { createBatchReadIndexedNotes } from './batch-read-indexed-notes';
import { createCustomTools } from './custom-tools';
import { createFindInIndexedNote } from './find-in-indexed-note';
import { createGetWorkspaceContext } from './get-workspace-context';
import { createGetWorkspaceTree } from './get-workspace-tree';
import { createReadIndexedNoteContentRange } from './read-indexed-note-content-range';
import { createToolContext, type CustomToolDeps } from './tool-context';

export function createAssistantTools(deps: CustomToolDeps) {
  const { listWorkspaces: _listWorkspaces, ...tools } = createCustomTools(deps);
  const context = createToolContext(deps);
  return {
    ...tools,
    batchGetNotes: createBatchGetNotes(context),
    batchReadIndexedNotes: createBatchReadIndexedNotes(context),
    readIndexedNoteContentRange: createReadIndexedNoteContentRange(context),
    findInIndexedNote: createFindInIndexedNote(context),
    getWorkspaceContext: createGetWorkspaceContext(context),
    getWorkspaceTree: createGetWorkspaceTree(context),
  };
}
