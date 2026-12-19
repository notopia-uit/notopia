import { setTimeout } from 'node:timers/promises';

import {
  Controller,
  Get,
  Headers,
  Logger,
  Param,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';

import { HttpUserGuard, ReqUser, type User } from '../common';
import { AiError, AiExceptionFilter } from '../common/ai-error';
import { RunObservationService } from './run-observation.service';

@Controller('ai/workspaces/:workspaceId/sessions/:sessionId/runs/:runId')
@UseFilters(AiExceptionFilter)
@UseGuards(HttpUserGuard)
export class RunObservationController {
  private readonly logger = new Logger(RunObservationController.name);
  constructor(private readonly observations: RunObservationService) {}

  @Get()
  status(
    @ReqUser() user: User,
    @Param('workspaceId') workspace: string,
    @Param('sessionId') session: string,
    @Param('runId') run: string
  ) {
    return this.observations.snapshot(user.id, workspace, session, run);
  }

  @Get('events')
  async events(
    @ReqUser() user: User,
    @Param('workspaceId') workspace: string,
    @Param('sessionId') session: string,
    @Param('runId') run: string,
    @Headers('last-event-id') cursor: string | undefined,
    @Res() response: Response
  ) {
    let revision = cursor === undefined ? 0 : Number(cursor);
    if (!Number.isSafeInteger(revision) || revision < 0)
      throw new AiError(400, 'invalidAiRequest', 'Invalid observation cursor.');
    let snapshot = await this.observations.snapshot(user.id, workspace, session, run);
    if (revision > snapshot.revision)
      throw new AiError(400, 'invalidAiRequest', 'Observation cursor is ahead of this run.');
    const abort = new AbortController();
    const close = () => abort.abort();
    response.once('close', close);
    response.setHeader('Content-Type', 'text/event-stream');
    response.setHeader('Cache-Control', 'no-cache, no-transform');
    response.flushHeaders();
    const until = Date.now() + 60000;
    const write = async (chunk: string) => {
      if (response.write(chunk)) return;
      await new Promise<void>((resolve, reject) => {
        const cleanup = () => {
          response.off('drain', drain);
          abort.signal.removeEventListener('abort', disconnected);
          clearTimeout(timer);
        };
        const drain = () => {
          cleanup();
          resolve();
        };
        const disconnected = () => {
          cleanup();
          reject(new Error('Observer disconnected.'));
        };
        const timer = globalThis.setTimeout(() => {
          cleanup();
          reject(new Error('Observer backpressure timed out.'));
        }, 5000);
        response.once('drain', drain);
        abort.signal.addEventListener('abort', disconnected, { once: true });
        if (abort.signal.aborted) disconnected();
      });
    };
    try {
      while (!abort.signal.aborted && Date.now() < until) {
        if (snapshot.revision > revision) {
          await write(
            `id: ${snapshot.revision}\nevent: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`
          );
          revision = snapshot.revision;
        }
        if (snapshot.run.finishedAt) break;
        await write(': observing\n\n');
        await setTimeout(1000, undefined, { signal: abort.signal });
        snapshot = await this.observations.snapshot(user.id, workspace, session, run);
      }
    } catch (error) {
      if (!abort.signal.aborted) {
        this.logger.warn({ error }, 'Run observation closed');
        response.write('event: access-ended\ndata: {}\n\n');
      }
    } finally {
      response.off('close', close);
      response.end();
    }
  }
}
