import { createGetNote } from './get-note';
import { createGetNoteWorkspace } from './get-note-workspace';
import { createListWorkspaces } from './list-workspaces';
import { createReadIndexedNoteContent } from './read-indexed-note-content';
import { createSearchNotes } from './search-notes';
import { createToolContext, type CustomToolDeps } from './tool-context';

export type { CustomToolDeps } from './tool-context';

export function createCustomTools(deps: CustomToolDeps) {
  const context = createToolContext(deps);

  return {
    searchNotes: createSearchNotes(context),
    getNote: createGetNote(context),
    getNoteWorkspace: createGetNoteWorkspace(context),
    readIndexedNoteContent: createReadIndexedNoteContent(context),
    listWorkspaces: createListWorkspaces(context),
  };
}

export type CustomTools = ReturnType<typeof createCustomTools>;
