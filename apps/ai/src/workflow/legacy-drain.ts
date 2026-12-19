import { Redis } from 'ioredis';
import { DataSource, In, IsNull } from 'typeorm';

import { AiRunEntity, AiRunStatus } from '../database/entities/ai-run.entity';
import { AiSessionEntity } from '../database/entities/ai-session.entity';
import { lockSessionForAppend } from '../database/lock-session-for-append';

const active = [AiRunStatus.Running, AiRunStatus.AwaitingClient, AiRunStatus.AwaitingApproval];
const fenceTask = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local task = cjson.decode(raw)
if task.state ~= 'running' and task.state ~= 'awaiting-client' and task.state ~= 'awaiting-approval' then return 0 end
if ARGV[1] == 'fence' then
  task.state = 'cancelled'
  task.tokenHash = nil
  task.pendingApproval = nil
  task.pendingCalls = '[]'
  task.revision = (task.revision or 0) + 1
  redis.call('SET', KEYS[1], cjson.encode(task), 'KEEPTTL')
end
return 1
`;

// Administrative only. Old binaries must be stopped before using fence mode.
export async function drainLegacy(database: DataSource, redis: Redis, fence = false) {
  let tasks = 0;
  const seen = new Set<string>();
  for await (const keys of redis.scanStream({ match: 'ai:task:*', count: 100 })) {
    for (const key of keys as string[]) {
      if (seen.has(key)) continue;
      seen.add(key);
      if (seen.size > 10000)
        throw new Error('Legacy inventory exceeds the bounded scan; drain offline.');
      tasks += Number(await redis.eval(fenceTask, 1, key, fence ? 'fence' : 'inspect'));
    }
  }
  const runs = await database.manager.find(AiRunEntity, {
    where: { workflowPhase: IsNull(), status: In(active) },
    take: 10001,
  });
  if (runs.length > 10000)
    throw new Error('Legacy run inventory exceeds the bounded scan; drain offline.');
  if (fence) {
    for (const snapshot of runs) {
      await database.transaction(async (manager) => {
        const session = await manager.findOneBy(AiSessionEntity, { id: snapshot.sessionId });
        if (!session) return;
        if (!(await lockSessionForAppend(manager, session.workspaceId, session.id))) return;
        const run = await manager.findOneBy(AiRunEntity, { id: snapshot.id });
        if (!run || run.workflowPhase !== null || !active.includes(run.status)) return;
        run.status = AiRunStatus.Interrupted;
        run.errorCode = 'legacyDrained';
        run.finishedAt = new Date();
        run.revision++;
        await manager.save(run);
      });
    }
  }
  return { legacyTasks: tasks, legacyRuns: runs.length, fenced: fence };
}
