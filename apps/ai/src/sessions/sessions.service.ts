import { randomUUID } from 'node:crypto';

import { status } from '@grpc/grpc-js';
import { Injectable, Logger, Optional } from '@nestjs/common';
import type {
  AiMessagePage,
  AiSession,
  AiSessionPage,
  CreateAiSession,
  RenameAiSession,
} from '@notopia-uit/api-ai-nestjs-server/models';
import { DataSource, EntityManager, In } from 'typeorm';

import { AuthorizationService } from '../authorization/authorization.service';
import { AiError } from '../common/ai-error';
import { isGrpcError } from '../common/grpc';
import { AiMessageEntity } from '../database/entities/ai-message.entity';
import { AiRunEntity, AiRunStatus } from '../database/entities/ai-run.entity';
import { AiSessionEntity } from '../database/entities/ai-session.entity';
import { enqueueWorkflowCleanup } from '../workflow/run-binding.service';
import {
  encodeCursor,
  messageCursor,
  pageLimit,
  sessionCursor,
  validateSessionIds,
} from './session-request';
import { messageResponse, runResponse, sessionResponse } from './session-response';
import { SessionRunsService } from './session-runs.service';

const activeStatuses = [
  AiRunStatus.Running,
  AiRunStatus.AwaitingClient,
  AiRunStatus.AwaitingApproval,
];

type WorkspacePermissions = Awaited<ReturnType<AuthorizationService['permissions']>>;

export const SessionCapability = {
  Read: 'canRead',
  Write: 'canWrite',
  Delete: 'canDelete',
} as const satisfies Record<string, keyof WorkspacePermissions>;

type Capability = (typeof SessionCapability)[keyof typeof SessionCapability];

@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);

  constructor(
    private readonly datasource: DataSource,
    private readonly authorization: AuthorizationService,
    @Optional() private readonly runs?: SessionRunsService
  ) {}

  async authorize(userId: string, workspaceId: string, capability: Capability) {
    validateSessionIds(workspaceId);
    let permissions: WorkspacePermissions;
    try {
      permissions = await this.authorization.permissions(userId, workspaceId);
    } catch (error) {
      if (
        isGrpcError(error) &&
        (error.code === status.NOT_FOUND || error.code === status.PERMISSION_DENIED)
      ) {
        throw new AiError(404, 'notFound', 'Workspace not found.');
      }
      this.logger.error({ err: error, workspaceId }, 'Session authorization failed');
      throw new AiError(503, 'authorizationServiceUnavailable', 'Authorization is unavailable.');
    }
    if (!permissions.canRead && !permissions.canWrite && !permissions.canDelete) {
      throw new AiError(404, 'notFound', 'Workspace not found.');
    }
    if (!permissions[capability]) throw new AiError(403, 'forbidden', 'Access denied.');
  }

  private async findSession(
    manager: EntityManager,
    workspaceId: string,
    id: string,
    options: { forUpdate?: boolean } = {}
  ) {
    const session = await manager.findOne(AiSessionEntity, {
      where: { workspaceId, id },
      ...(options.forUpdate && { lock: { mode: 'pessimistic_write' as const } }),
    });
    if (!session) throw new AiError(404, 'notFound', 'Conversation not found.');
    return session;
  }

  private activeRun(manager: EntityManager, sessionId: string) {
    return manager.findOneBy(AiRunEntity, { sessionId, status: In(activeStatuses) });
  }

  async create(userId: string, workspaceId: string, input: CreateAiSession): Promise<AiSession> {
    validateSessionIds(workspaceId);
    await this.authorize(userId, workspaceId, SessionCapability.Write);
    const session = await this.datasource.manager.save(
      AiSessionEntity,
      this.datasource.manager.create(AiSessionEntity, {
        id: randomUUID(),
        workspaceId,
        createdBy: userId,
        title: input.title ?? 'New conversation',
      })
    );
    return sessionResponse(session);
  }

  async get(userId: string, workspaceId: string, sessionId: string): Promise<AiSession> {
    validateSessionIds(workspaceId, sessionId);
    await this.authorize(userId, workspaceId, SessionCapability.Read);
    await this.runs?.reconcile(workspaceId, sessionId);
    const manager = this.datasource.manager;
    const session = await this.findSession(manager, workspaceId, sessionId);
    return sessionResponse(session, (await this.activeRun(manager, sessionId)) ?? undefined);
  }

  async list(
    userId: string,
    workspaceId: string,
    cursorValue?: unknown,
    limitValue?: unknown
  ): Promise<AiSessionPage> {
    validateSessionIds(workspaceId);
    const cursor = sessionCursor(cursorValue, workspaceId);
    const limit = pageLimit(limitValue);
    await this.authorize(userId, workspaceId, SessionCapability.Read);
    await this.runs?.reconcile(workspaceId);
    const query = this.datasource.manager
      .createQueryBuilder(AiSessionEntity, 'session')
      .where('session.workspaceId = :workspaceId', { workspaceId })
      .addSelect(
        `to_char(session."lastActivityAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        'cursorActivity'
      )
      .orderBy('session.lastActivityAt', 'DESC')
      .addOrderBy('session.id', 'DESC')
      .limit(limit + 1);
    if (cursor) {
      query.andWhere(
        '(session."lastActivityAt", session.id) < (CAST(:activity AS timestamptz), CAST(:id AS uuid))',
        { activity: cursor.activity, id: cursor.id }
      );
    }
    const { entities, raw } = await query.getRawAndEntities<{ cursorActivity: string }>();
    const page = entities.slice(0, limit);
    const runs = page.length
      ? await this.datasource.manager.findBy(AiRunEntity, {
          sessionId: In(page.map((session) => session.id)),
          status: In(activeStatuses),
        })
      : [];
    const bySession = new Map(runs.map((run) => [run.sessionId, run]));
    const last = page.at(-1);
    return {
      data: page.map((session) => sessionResponse(session, bySession.get(session.id))),
      ...(entities.length > limit &&
        last && {
          nextCursor: encodeCursor({
            kind: 'sessions',
            workspaceId,
            id: last.id,
            activity: raw[limit - 1].cursorActivity,
          }),
        }),
    };
  }

  async messages(
    userId: string,
    workspaceId: string,
    sessionId: string,
    cursorValue?: unknown,
    limitValue?: unknown
  ): Promise<AiMessagePage> {
    validateSessionIds(workspaceId, sessionId);
    const cursor = messageCursor(cursorValue, workspaceId, sessionId);
    const limit = pageLimit(limitValue);
    await this.authorize(userId, workspaceId, SessionCapability.Read);
    await this.runs?.reconcile(workspaceId, sessionId);
    await this.findSession(this.datasource.manager, workspaceId, sessionId);
    const query = this.datasource.manager
      .createQueryBuilder(AiMessageEntity, 'message')
      .innerJoin(AiSessionEntity, 'session', 'session.id = message.sessionId')
      .innerJoinAndMapOne(
        'message.run',
        AiRunEntity,
        'run',
        'run.id = message.runId AND run.sessionId = message.sessionId'
      )
      .where('session.workspaceId = :workspaceId AND message.sessionId = :sessionId', {
        workspaceId,
        sessionId,
      })
      .orderBy('message.sequence', 'DESC')
      .limit(limit + 1);
    if (cursor) query.andWhere('message.sequence < :sequence', { sequence: cursor.sequence });
    const messages = (await query.getMany()) as (AiMessageEntity & { run: AiRunEntity })[];
    const page = messages.slice(0, limit).reverse();
    return {
      data: page.map((message) => messageResponse(message, message.run)),
      ...(messages.length > limit && {
        nextCursor: encodeCursor({
          kind: 'messages',
          workspaceId,
          sessionId,
          sequence: page[0].sequence,
        }),
      }),
    };
  }

  async rename(
    userId: string,
    workspaceId: string,
    sessionId: string,
    input: RenameAiSession
  ): Promise<AiSession> {
    validateSessionIds(workspaceId, sessionId);
    await this.authorize(userId, workspaceId, SessionCapability.Write);
    return this.datasource.transaction(async (manager) => {
      const session = await this.findSession(manager, workspaceId, sessionId, { forUpdate: true });
      if (session.version !== input.version || session.version === 2147483647) {
        throw new AiError(409, 'staleSessionVersion', 'Refresh the conversation before renaming.');
      }
      session.title = input.title;
      session.version += 1;
      await manager.save(session);
      return sessionResponse(session, (await this.activeRun(manager, sessionId)) ?? undefined);
    });
  }

  async delete(userId: string, workspaceId: string, sessionId: string): Promise<void> {
    validateSessionIds(workspaceId, sessionId);
    await this.authorize(userId, workspaceId, SessionCapability.Delete);
    await this.runs?.reconcile(workspaceId, sessionId);
    await this.datasource.transaction(async (manager) => {
      await this.findSession(manager, workspaceId, sessionId, { forUpdate: true });
      const run = await this.activeRun(manager, sessionId);
      if (run) {
        throw new AiError(409, 'activeRunConflict', 'This conversation has an active run.', {
          activeRun: runResponse(run),
        });
      }
      for (const retained of await manager.findBy(AiRunEntity, { sessionId })) {
        await enqueueWorkflowCleanup(manager, retained);
      }
      await manager.delete(AiSessionEntity, { workspaceId, id: sessionId });
    });
  }

  async purgeWorkspace(workspaceId: string): Promise<void> {
    validateSessionIds(workspaceId);
    await this.datasource.transaction(async (manager) => {
      const sessions = await manager.find(AiSessionEntity, {
        where: { workspaceId },
        order: { id: 'ASC' },
        lock: { mode: 'pessimistic_write' },
      });
      for (const session of sessions) {
        for (const run of await manager.findBy(AiRunEntity, { sessionId: session.id })) {
          await enqueueWorkflowCleanup(manager, run);
        }
        await manager.delete(AiSessionEntity, { id: session.id });
      }
    });
  }
}
