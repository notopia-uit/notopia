import type { AiMessage, AiRun, AiSession } from '@notopia-uit/api-ai-nestjs-server/models';

import type { AiMessageEntity } from '../database/entities/ai-message.entity';
import type { AiRunEntity } from '../database/entities/ai-run.entity';
import type { AiSessionEntity } from '../database/entities/ai-session.entity';

export function runResponse(run: AiRunEntity): AiRun {
  return {
    id: run.id,
    initiatedBy: run.requestedBy,
    promptMessageId: run.promptMessageId,
    status: run.status as AiRun['status'],
    startedAt: run.startedAt.toISOString(),
    ...(run.targetNoteId && { targetNoteId: run.targetNoteId }),
    ...(run.finishedAt && { finishedAt: run.finishedAt.toISOString() }),
    ...(run.errorCode && { errorCode: run.errorCode }),
  };
}

export function sessionResponse(session: AiSessionEntity, activeRun?: AiRunEntity): AiSession {
  return {
    id: session.id,
    workspaceId: session.workspaceId,
    title: session.title,
    createdBy: session.createdBy,
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
    lastActivityAt: session.lastActivityAt.toISOString(),
    version: session.version,
    ...(activeRun && { activeRun: runResponse(activeRun) }),
  };
}

export function messageResponse(message: AiMessageEntity, run: AiRunEntity): AiMessage {
  return {
    id: message.id,
    messageId: message.messageId,
    sessionId: message.sessionId,
    runId: message.runId,
    run: runResponse(run),
    sequence: message.sequence,
    role: message.role as AiMessage['role'],
    ...(message.authorId && { authorUserId: message.authorId }),
    parts: message.parts,
    schemaVersion: 1,
    createdAt: message.createdAt.toISOString(),
  };
}
