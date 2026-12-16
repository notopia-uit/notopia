import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { DataSource } from 'typeorm';

import { migrations } from '../database/migrations';
import { UsageService } from './usage/usage.service';
import { WorkflowHost } from './workflow/workflow-host';

interface HealthResponse {
  status: 'up' | 'down';
  details?: Record<string, { status: 'up' | 'down' }>;
}

@Controller('ai/health')
export class HealthController {
  constructor(
    private readonly usage: UsageService,
    private readonly dataSource: DataSource,
    private readonly workflow?: WorkflowHost
  ) {}

  @Get()
  health(): HealthResponse {
    return this.live();
  }

  @Get('live')
  live(): HealthResponse {
    return { status: 'up' };
  }

  @Get('startup')
  async startup(@Res({ passthrough: true }) response: Response): Promise<HealthResponse> {
    try {
      const applied = await this.dataSource.query<{ name: string }[]>(
        'SELECT "name" FROM "migrations"'
      );
      if (
        migrations.every((migration) => applied.some((row) => row.name === new migration().name))
      ) {
        return { status: 'up', details: { migrations: { status: 'up' } } };
      }
    } catch {
      response.status(503);
      return { status: 'down', details: { migrations: { status: 'down' } } };
    }
    response.status(503);
    return { status: 'down', details: { migrations: { status: 'down' } } };
  }

  @Get('ready')
  async ready(@Res({ passthrough: true }) response: Response): Promise<HealthResponse> {
    const [redis, postgres] = await Promise.allSettled([
      this.usage.pingRedis(),
      this.dataSource.query('SELECT 1'),
    ]);
    const workflowReady =
      (await this.workflow?.isReady()) ?? process.env.NOTOPIA_AI_WORKFLOW_ENABLED !== 'true';
    const down = redis.status === 'rejected' || postgres.status === 'rejected' || !workflowReady;
    if (down) {
      response.status(503);
    }
    return {
      status: down ? 'down' : 'up',
      details: {
        ...(process.env.NOTOPIA_AI_WORKFLOW_ENABLED === 'true'
          ? { workflow: { status: workflowReady ? ('up' as const) : ('down' as const) } }
          : {}),
        redis: { status: redis.status === 'fulfilled' ? 'up' : 'down' },
        postgres: { status: postgres.status === 'fulfilled' ? 'up' : 'down' },
      },
    };
  }
}
