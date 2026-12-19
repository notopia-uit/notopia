import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { AiError } from '../common/ai-error';
import { AiMessageEntity } from '../database/entities/ai-message.entity';
import { AiRunEntity } from '../database/entities/ai-run.entity';
import { AiSessionEntity } from '../database/entities/ai-session.entity';
import { validateSessionIds } from '../sessions/session-request';
import { messageResponse, runResponse } from '../sessions/session-response';
import { SessionCapability, SessionsService } from '../sessions/sessions.service';

@Injectable()
export class RunObservationService {
  constructor(
    private readonly database: DataSource,
    private readonly sessions: SessionsService
  ) {}

  async snapshot(userId: string, workspaceId: string, sessionId: string, runId: string) {
    validateSessionIds(workspaceId, sessionId);
    validateSessionIds(runId);
    await this.sessions.authorize(userId, workspaceId, SessionCapability.Read);
    return this.database.transaction(async (manager) => {
      const session = await manager.findOne(AiSessionEntity, {
        where: { id: sessionId, workspaceId },
        lock: { mode: 'pessimistic_read' },
      });
      if (!session) throw new AiError(404, 'notFound', 'Conversation not found.');
      const run = await manager.findOneBy(AiRunEntity, { id: runId, sessionId });
      if (!run) throw new AiError(404, 'notFound', 'Run not found.');
      const messages = await manager.find(AiMessageEntity, {
        where: { sessionId, runId },
        order: { sequence: 'ASC' },
      });
      return {
        run: runResponse(run),
        revision: run.revision,
        displayOnly: true,
        messages: messages.map((message) => messageResponse(message, run)),
      };
    });
  }
}
