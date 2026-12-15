import type { AuthorizationService } from '#/authorization/authorization.service';
import type { NoteService } from '#/note/note.service';
import type { SearchService } from '#/search/search.service';

export interface ToolContext {
  userId: string;
  workspaceId: string;
  noteClient: NoteService;
  search: SearchService;
  authorization: AuthorizationService;
  abortSignal: AbortSignal;
}
