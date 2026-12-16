import { Injectable } from '@nestjs/common';

import { AssistantAdmissionService } from './assistant-admission.service';
import { AssistantCancellationService } from './assistant-cancellation.service';
import { AssistantResultsService } from './assistant-results.service';
import type { AiRequestBody } from './chat-request.dto';
import { EditorGenerationService } from './editor-generation.service';

@Injectable()
export class AiService {
  constructor(
    private readonly editor: EditorGenerationService,
    private readonly admission: AssistantAdmissionService,
    private readonly results: AssistantResultsService,
    private readonly cancellation: AssistantCancellationService
  ) {}

  async streamRequest(
    body: AiRequestBody,
    userId: string,
    signal: AbortSignal,
    headerWorkspace?: string
  ) {
    if ('action' in body) {
      if (body.action === 'continue')
        return this.results.resumeRun(body, userId, signal, headerWorkspace);
      await this.cancellation.cancel(body, userId, headerWorkspace);
      return null;
    }
    return body.assistantMode
      ? this.admission.createFromConversation(
          {
            messages: body.messages,
            workspaceId: body.workspaceId,
            noteId: body.noteId,
            toolDefinitions: body.toolDefinitions,
          },
          userId,
          signal,
          headerWorkspace
        )
      : this.editor.stream(body, userId, signal, headerWorkspace);
  }
}
