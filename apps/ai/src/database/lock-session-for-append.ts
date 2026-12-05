import type { EntityManager } from 'typeorm';

import { AiMessageEntity } from './entities/ai-message.entity';
import { AiSessionEntity } from './entities/ai-session.entity';

export async function lockSessionForAppend(
  manager: EntityManager,
  workspaceId: string,
  sessionId: string
) {
  if (!manager.queryRunner?.isTransactionActive) {
    throw new Error('Session append requires an active transaction');
  }
  const session = await manager.findOne(AiSessionEntity, {
    where: { id: sessionId, workspaceId },
    lock: { mode: 'pessimistic_write' },
  });
  if (!session) return null;

  const result = await manager
    .createQueryBuilder(AiMessageEntity, 'message')
    .select('MAX(message.sequence)', 'sequence')
    .where('message.sessionId = :sessionId', { sessionId })
    .getRawOne<{ sequence: string | null }>();
  const nextSequence = Number(result?.sequence ?? 0) + 1;
  if (!Number.isSafeInteger(nextSequence)) {
    throw new Error('Session message sequence exhausted');
  }
  return { session, nextSequence };
}
