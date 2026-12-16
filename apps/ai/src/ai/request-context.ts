import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { AuthorizationService } from '#/authorization/authorization.service';
import { AiError } from '#/common/ai-error';
import { NoteService } from '#/note/note.service';
import { SearchService } from '#/search/search.service';

import type { AssistantContext } from './assistant-input';

@Injectable()
export class AiRequestContext {
  constructor(
    private readonly noteClient: NoteService,
    private readonly search: SearchService,
    private readonly authorization: AuthorizationService
  ) {}

  async resolveWorkspace(body: AssistantContext, userId: string, headerWorkspace?: string) {
    if (headerWorkspace && !z.uuid().safeParse(headerWorkspace).success) {
      throw new AiError(400, 'invalidWorkspace', 'X-Workspace-Id must be a UUID.');
    }
    if (body.workspaceId && headerWorkspace && body.workspaceId !== headerWorkspace) {
      throw new AiError(400, 'invalidWorkspace', 'Workspace contexts do not match.');
    }
    let workspaceId = body.workspaceId ?? headerWorkspace;
    if (body.noteId) {
      const workspace = await this.noteClient.getNoteWorkspace(userId, body.noteId);
      if (!workspace || (workspaceId && workspaceId !== workspace.id)) {
        throw new AiError(403, 'forbidden', 'Note is outside this workspace.');
      }
      workspaceId = workspace.id;
    }
    if (!workspaceId) {
      const workspaces = await this.authorization.getUserWorkspaces({ userId });
      if (workspaces.length !== 1) {
        throw new AiError(
          400,
          'workspaceRequired',
          'Provide workspaceId, noteId, or X-Workspace-Id for AI billing and tools.'
        );
      }
      workspaceId = workspaces[0].workspaceId;
    }
    const permissions = await this.authorization.permissions(userId, workspaceId);
    if (!permissions.canRead) throw new AiError(403, 'forbidden', 'Workspace access denied.');
    if (Object.keys(body.toolDefinitions ?? {}).length && !permissions.canWrite) {
      throw new AiError(403, 'forbidden', 'Editing tools require workspace write permission.');
    }
    return workspaceId;
  }

  createToolContext(userId: string, workspaceId: string, abortSignal: AbortSignal) {
    return {
      userId,
      workspaceId,
      noteClient: this.noteClient,
      search: this.search,
      authorization: this.authorization,
      abortSignal,
    };
  }
}
