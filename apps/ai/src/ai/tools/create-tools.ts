import { toolDefinitionsToToolSet } from '@blocknote/xl-ai/server';
import type { ToolSet } from 'ai';

import { AiError } from '#/common/ai-error';

import type { ToolDefinitions } from '../chat-request.dto';
import { createOpenNoteForEditing } from './browser/open-note-for-editing';
import { createGetNote } from './reads/get-note';
import { createGetNoteWorkspace } from './reads/get-note-workspace';
import { createListWorkspaces } from './reads/list-workspaces';
import { createReadIndexedNoteContent } from './reads/read-indexed-note-content';
import { createSearchNotes } from './reads/search-notes';
import type { ToolContext } from './tool-context';

export function createReadTools(context: ToolContext) {
  return {
    searchNotes: createSearchNotes(context),
    getNote: createGetNote(context),
    getNoteWorkspace: createGetNoteWorkspace(context),
    readIndexedNoteContent: createReadIndexedNoteContent(context),
  };
}

export function createGeneralChatTools(context: ToolContext) {
  return { ...createReadTools(context), listWorkspaces: createListWorkspaces(context) };
}

export function createAssistantTools(
  context: ToolContext,
  options: { canWrite: boolean; targetNoteId?: string; toolDefinitions?: ToolDefinitions }
): ToolSet {
  const tools: ToolSet = createReadTools(context);
  if (!options.canWrite) return tools;

  tools.openNoteForEditing = createOpenNoteForEditing();
  if (!options.targetNoteId || !options.toolDefinitions) return tools;

  if (Object.keys(options.toolDefinitions).some((name) => name !== 'applyDocumentOperations')) {
    throw new AiError(400, 'invalidAiRequest', 'Unsupported assistant document tool.');
  }
  const definition = options.toolDefinitions.applyDocumentOperations;
  if (!definition) return tools;

  const documentTools = toolDefinitionsToToolSet({
    applyDocumentOperations: definition,
  } as Parameters<typeof toolDefinitionsToToolSet>[0]);
  tools.applyDocumentOperations = documentTools.applyDocumentOperations;
  return tools;
}
