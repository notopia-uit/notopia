import { randomUUID } from 'node:crypto';

import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { UIMessage } from 'ai';
import { DataSource, In, IsNull, LessThanOrEqual, type EntityManager } from 'typeorm';

import type { TaskOwner } from '../ai/assistant-task.types';
import { AiError } from '../common/ai-error';
import { AiMessageEntity, AiMessageRole } from '../database/entities/ai-message.entity';
import { AiRunEntity, AiRunStatus } from '../database/entities/ai-run.entity';
import { AiSessionEntity } from '../database/entities/ai-session.entity';
import { lockSessionForAppend } from '../database/lock-session-for-append';
import { enqueueWorkflowCleanup } from '../workflow/run-binding.service';
import { runResponse } from './session-response';
import { modelHistory, persistedMessage } from './session-transcript';

const active = [AiRunStatus.Running, AiRunStatus.AwaitingClient, AiRunStatus.AwaitingApproval];
export type RunBinding = {
  owner: TaskOwner;
  revision: number;
  deadline: number;
};

@Injectable()
export class SessionRunsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SessionRunsService.name);
  private timer?: ReturnType<typeof setInterval>;
  private sweeping = false;

  constructor(private readonly datasource: DataSource) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      void this.sweep().catch((err) => this.logger.error({ err }, 'Run reconciliation failed'));
    }, 15000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async expireOverdueRunsInSession(manager: EntityManager, sessionId: string) {
    await manager
      .createQueryBuilder()
      .update(AiRunEntity)
      .set({
        status: AiRunStatus.Interrupted,
        finishedAt: () => 'CURRENT_TIMESTAMP',
        errorCode: 'runExpired',
        revision: () => '"revision" + 1',
      })
      .where('"sessionId" = :sessionId', { sessionId })
      .andWhere('"status" IN (:...active)', { active })
      .andWhere('"workflowPhase" IS NULL')
      .andWhere('"leaseExpiresAt" <= CURRENT_TIMESTAMP')
      .execute();
  }

  async reconcile(workspaceId: string, sessionId?: string) {
    const runs = this.datasource.manager
      .createQueryBuilder(AiRunEntity, 'run')
      .innerJoin(AiSessionEntity, 'session', 'session.id = run.sessionId')
      .where('session.workspaceId = :workspaceId', { workspaceId })
      .andWhere('run.status IN (:...active)', { active })
      .andWhere('run.workflowPhase IS NULL')
      .andWhere('run.leaseExpiresAt <= CURRENT_TIMESTAMP')
      .orderBy('run.leaseExpiresAt', 'ASC')
      .limit(100);
    if (sessionId) runs.andWhere('run.sessionId = :sessionId', { sessionId });
    const expired = await runs.getMany();
    for (const run of expired) {
      await this.datasource.transaction(async (manager) => {
        const session = await manager.findOne(AiSessionEntity, {
          where: { id: run.sessionId, workspaceId },
          lock: { mode: 'pessimistic_write' },
        });
        if (session) await this.expireOverdueRunsInSession(manager, session.id);
      });
    }
  }

  async sweep() {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const runs = await this.datasource.manager.find(AiRunEntity, {
        where: {
          status: In(active),
          leaseExpiresAt: LessThanOrEqual(new Date()),
          workflowPhase: IsNull(),
        },
        take: 100,
        order: { leaseExpiresAt: 'ASC' },
      });
      for (const run of runs) {
        await this.datasource.transaction(async (manager) => {
          const session = await manager.findOne(AiSessionEntity, {
            where: { id: run.sessionId },
            lock: { mode: 'pessimistic_write' },
          });
          if (session) await this.expireOverdueRunsInSession(manager, session.id);
        });
      }
    } finally {
      this.sweeping = false;
    }
  }

  async admit(
    userId: string,
    workspaceId: string,
    sessionId: string,
    prompt: UIMessage,
    timeoutMs: number,
    targetNoteId?: string
  ): Promise<RunBinding> {
    return this.datasource.transaction(async (manager) => {
      const locked = await lockSessionForAppend(manager, workspaceId, sessionId);
      if (!locked) throw new AiError(404, 'notFound', 'Conversation not found.');
      await this.expireOverdueRunsInSession(manager, sessionId);
      const run = await manager.findOneBy(AiRunEntity, { sessionId, status: In(active) });
      if (run)
        throw new AiError(409, 'activeRunConflict', 'This conversation has an active run.', {
          activeRun: runResponse(run),
        });
      if (await manager.findOneBy(AiMessageEntity, { sessionId, messageId: prompt.id }))
        throw new AiError(409, 'duplicateMessageId', 'This message has already been submitted.');
      const now = new Date();
      const deadline = now.getTime() + timeoutMs;
      const runId = randomUUID();
      await manager.insert(AiRunEntity, {
        id: runId,
        sessionId,
        requestedBy: userId,
        promptMessageId: prompt.id,
        status: AiRunStatus.Running,
        revision: 1,
        startedAt: now,
        leaseExpiresAt: new Date(deadline),
        targetNoteId: targetNoteId ?? null,
      });
      await manager.save(AiMessageEntity, {
        id: randomUUID(),
        sessionId,
        runId,
        messageId: prompt.id,
        sequence: locked.nextSequence,
        role: AiMessageRole.User,
        authorId: userId,
        parts: persistedMessage(prompt).parts,
      });
      if (locked.nextSequence === 1 && locked.session.title === 'New conversation') {
        locked.session.title = prompt.parts
          .filter((part) => part.type === 'text')
          .map((part) => part.text)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 200);
        locked.session.version += 1;
      }
      locked.session.lastActivityAt = now;
      await manager.save(locked.session);
      return {
        owner: {
          userId,
          workspaceId,
          sessionId,
          runId,
        },
        revision: 1,
        deadline,
      };
    });
  }

  async history(binding: RunBinding) {
    const messages = await this.datasource.manager.find(AiMessageEntity, {
      where: { sessionId: binding.owner.sessionId! },
      order: { sequence: 'DESC' },
      take: 100,
    });
    return modelHistory(
      messages.reverse().map((message) => ({
        id: message.messageId,
        role: message.role,
        parts: message.parts as UIMessage['parts'],
      }))
    );
  }

  async resume(
    owner: TaskOwner,
    cancelling = false,
    waitingStatus:
      | AiRunStatus.AwaitingClient
      | AiRunStatus.AwaitingApproval = AiRunStatus.AwaitingClient
  ): Promise<RunBinding> {
    return this.datasource.transaction(async (manager) => {
      const session = await lockSessionForAppend(manager, owner.workspaceId, owner.sessionId!);
      if (!session) throw new AiError(404, 'notFound', 'Conversation not found.');
      await this.expireOverdueRunsInSession(manager, session.session.id);
      const run = await manager.findOneBy(AiRunEntity, {
        id: owner.runId!,
        sessionId: owner.sessionId!,
      });
      if (!run) throw new AiError(404, 'notFound', 'Run not found.');
      if (run.requestedBy !== owner.userId)
        throw new AiError(403, 'forbidden', 'Only the initiating user can control this run.');
      if (!(cancelling ? active.includes(run.status) : run.status === waitingStatus)) this.stale();
      return {
        owner,
        revision: run.revision,
        deadline: run.leaseExpiresAt.getTime(),
      };
    });
  }

  private stale(): never {
    throw new AiError(
      409,
      'invalidTaskState',
      'This run is no longer active. Refresh the conversation.'
    );
  }

  async controlBinding(owner: TaskOwner): Promise<RunBinding | undefined> {
    return this.datasource.transaction(async (manager) => {
      const session = await lockSessionForAppend(manager, owner.workspaceId, owner.sessionId!);
      if (!session) throw new AiError(404, 'notFound', 'Conversation not found.');
      await this.expireOverdueRunsInSession(manager, owner.sessionId!);
      const run = await manager.findOneBy(AiRunEntity, {
        id: owner.runId!,
        sessionId: owner.sessionId!,
      });
      if (!run) throw new AiError(404, 'notFound', 'Run not found.');
      if (run.requestedBy !== owner.userId)
        throw new AiError(403, 'forbidden', 'Only the initiating user can control this run.');
      if (!active.includes(run.status)) return undefined;
      return { owner, revision: run.revision, deadline: run.leaseExpiresAt.getTime() };
    });
  }

  async checkpoint(
    binding: RunBinding,
    messages: UIMessage[],
    status: AiRunStatus,
    targetNoteId?: string,
    errorCode?: string
  ): Promise<void> {
    const expectedRevision = binding.revision;
    const revision = await this.datasource.transaction(async (manager) => {
      const { owner } = binding;
      const locked = await lockSessionForAppend(manager, owner.workspaceId, owner.sessionId!);
      if (!locked) this.stale();
      const run = await manager.findOneBy(AiRunEntity, {
        id: owner.runId!,
        sessionId: owner.sessionId!,
        requestedBy: owner.userId,
      });
      if (!run || !active.includes(run.status) || run.revision !== expectedRevision) this.stale();
      if (run.leaseExpiresAt.getTime() <= Date.now() && status !== AiRunStatus.Interrupted)
        this.stale();
      let sequence = locked.nextSequence;
      for (const original of messages.filter((message) => message.role === 'assistant')) {
        const message = persistedMessage(original);
        if (!message.parts.length) continue;
        const existing = await manager.findOneBy(AiMessageEntity, {
          sessionId: owner.sessionId!,
          messageId: message.id,
        });
        if (existing && (existing.runId !== run.id || existing.role !== AiMessageRole.Assistant))
          this.stale();
        await manager.save(AiMessageEntity, {
          id: existing?.id ?? randomUUID(),
          sessionId: owner.sessionId!,
          runId: run.id,
          messageId: message.id,
          sequence: existing?.sequence ?? sequence++,
          role: AiMessageRole.Assistant,
          authorId: null,
          parts: message.parts,
          schemaVersion: 1,
        });
      }
      run.status = status;
      run.revision += 1;
      if (targetNoteId) run.targetNoteId = targetNoteId;
      run.errorCode = errorCode ?? null;
      if (!active.includes(status)) run.finishedAt = new Date();
      if (run.workflowPhase && !active.includes(status)) {
        run.workflowPending = null;
        if (status !== AiRunStatus.Completed) await enqueueWorkflowCleanup(manager, run);
      }
      await manager.save(run);
      locked.session.lastActivityAt = new Date();
      await manager.save(locked.session);
      return run.revision;
    });
    binding.revision = revision;
  }
}
