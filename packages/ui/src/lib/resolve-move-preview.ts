import type { NoteWorkspaceTreeFolder } from '@notopia-uit/api-gen';

import type { MovePreviewProposal } from '../contexts/move-preview-context';
import {
  MovePreviewAlreadyInDestinationError,
  MovePreviewDestinationUnresolvedError,
  MovePreviewNoteUnresolvedError,
} from './move-preview-errors';

export interface MovePreviewFolderIdentity {
  id: string;
  name: string;
}

export interface MovePreviewFolder extends MovePreviewFolderIdentity {
  path: MovePreviewFolderIdentity[];
}

export type ResolvedMovePreview =
  | {
      status: 'ready';
      note: { id: string; name: string };
      source: MovePreviewFolder;
      destination: MovePreviewFolder;
    }
  | {
      status: 'unavailable';
      reason: 'noteUnresolved';
      error: MovePreviewNoteUnresolvedError;
    }
  | {
      status: 'unavailable';
      reason: 'destinationUnresolved';
      error: MovePreviewDestinationUnresolvedError;
    }
  | {
      status: 'unavailable';
      reason: 'alreadyInDestination';
      error: MovePreviewAlreadyInDestinationError;
    };

export function resolveMovePreview(
  root: NoteWorkspaceTreeFolder,
  proposal: MovePreviewProposal
): ResolvedMovePreview {
  const folders = new Map<string, MovePreviewFolder>();
  const notes = new Map<string, { id: string; name: string; source: MovePreviewFolder }>();

  function visit(folder: NoteWorkspaceTreeFolder, parentPath: MovePreviewFolderIdentity[]) {
    const path = [...parentPath, { id: folder.id, name: folder.name }];
    const source = { id: folder.id, name: folder.name, path };
    folders.set(folder.id, source);
    for (const note of folder.notes) {
      notes.set(note.id, { id: note.id, name: note.name, source });
    }
    for (const child of folder.children) {
      visit(child, path);
    }
  }

  visit(root, []);

  const note = notes.get(proposal.noteId);
  if (!note) {
    return {
      status: 'unavailable',
      reason: 'noteUnresolved',
      error: new MovePreviewNoteUnresolvedError(),
    };
  }

  const destination = folders.get(proposal.destinationFolderId);
  if (!destination) {
    return {
      status: 'unavailable',
      reason: 'destinationUnresolved',
      error: new MovePreviewDestinationUnresolvedError(),
    };
  }
  if (note.source.id === destination.id) {
    return {
      status: 'unavailable',
      reason: 'alreadyInDestination',
      error: new MovePreviewAlreadyInDestinationError(),
    };
  }

  return {
    status: 'ready',
    note: { id: note.id, name: note.name },
    source: note.source,
    destination,
  };
}
