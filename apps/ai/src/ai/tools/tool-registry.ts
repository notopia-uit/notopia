import type { ToolSet } from 'ai';
import { z } from 'zod';

import { createBatchGetNotes } from './batch-get-notes';
import { createBatchReadIndexedNotes } from './batch-read-indexed-notes';
import { createFindInIndexedNote } from './find-in-indexed-note';
import { createGetNote } from './get-note';
import { createGetNoteWorkspace } from './get-note-workspace';
import { createGetWorkspaceContext } from './get-workspace-context';
import { createGetWorkspaceTree } from './get-workspace-tree';
import { createListWorkspaces } from './list-workspaces';
import { moveNoteInputSchema } from './move-note.schemas';
import { openNoteForEditingInputSchema } from './open-note-for-editing.schemas';
import { createReadIndexedNoteContent } from './read-indexed-note-content';
import { createReadIndexedNoteContentRange } from './read-indexed-note-content-range';
import { createSearchNotes } from './search-notes';
import type { ToolContext } from './tool-context';

type ServerScope = 'editor' | 'assistant';
type ToolRegistration =
  | {
      scope: ServerScope | 'shared';
      create: ((context: ToolContext) => ToolSet[string]) & { inputSchema: z.ZodObject };
    }
  | {
      scope: 'browser';
      inputSchema?: z.ZodObject;
    };

export const toolRegistry = {
  searchNotes: {
    scope: 'shared',
    create: createSearchNotes,
  },
  getNote: {
    scope: 'shared',
    create: createGetNote,
  },
  getNoteWorkspace: {
    scope: 'shared',
    create: createGetNoteWorkspace,
  },
  readIndexedNoteContent: {
    scope: 'shared',
    create: createReadIndexedNoteContent,
  },
  listWorkspaces: {
    scope: 'editor',
    create: createListWorkspaces,
  },
  batchGetNotes: {
    scope: 'assistant',
    create: createBatchGetNotes,
  },
  batchReadIndexedNotes: {
    scope: 'assistant',
    create: createBatchReadIndexedNotes,
  },
  readIndexedNoteContentRange: {
    scope: 'assistant',
    create: createReadIndexedNoteContentRange,
  },
  findInIndexedNote: {
    scope: 'assistant',
    create: createFindInIndexedNote,
  },
  getWorkspaceContext: {
    scope: 'assistant',
    create: createGetWorkspaceContext,
  },
  getWorkspaceTree: {
    scope: 'assistant',
    create: createGetWorkspaceTree,
  },
  openNoteForEditing: {
    scope: 'browser',
    inputSchema: openNoteForEditingInputSchema,
  },
  // BlockNote supplies live inputs; persisted operations are display-only.
  applyDocumentOperations: {
    scope: 'browser',
  },
  moveNote: {
    scope: 'browser',
    inputSchema: moveNoteInputSchema,
  },
} as const satisfies Record<string, ToolRegistration>;

export type ToolName = keyof typeof toolRegistry;

export type RegisteredTools<Scope extends ServerScope> = {
  [
    Name in ToolName as (typeof toolRegistry)[Name]['scope'] extends Scope | 'shared' ? Name : never
  ]: (typeof toolRegistry)[Name] extends {
    create: (context: ToolContext) => infer Result;
  }
    ? Result
    : never;
};

export function createRegisteredTools<Scope extends ServerScope>(
  scope: Scope,
  context: ToolContext
): RegisteredTools<Scope> {
  const tools: ToolSet = {};
  for (const [name, registration] of Object.entries(toolRegistry)) {
    if (registration.scope === 'browser') continue;
    if (registration.scope === 'shared' || registration.scope === scope) {
      tools[name] = registration.create(context);
    }
  }
  // The runtime scope filter mirrors the key filter in RegisteredTools.
  return tools as RegisteredTools<Scope>;
}

function createHistoryToolInputs(): ReadonlyMap<string, z.ZodType | undefined> {
  const inputs = new Map<string, z.ZodType | undefined>();
  for (const [name, registration] of Object.entries(toolRegistry)) {
    if (registration.scope === 'editor') continue;
    const schema =
      registration.scope === 'browser'
        ? 'inputSchema' in registration
          ? registration.inputSchema
          : undefined
        : registration.create.inputSchema;
    inputs.set(name, schema?.catchall(z.never()));
  }
  return inputs;
}

export const historyToolInputs = createHistoryToolInputs();
