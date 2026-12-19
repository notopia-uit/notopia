import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { Redis } from 'ioredis';
import { DataSource } from 'typeorm';

import { usageConfig } from '../config.factory';
import { drainLegacy } from './legacy-drain';

@Injectable()
export class LegacyDrainGuard implements OnApplicationBootstrap {
  constructor(private readonly database: DataSource) {}

  async onApplicationBootstrap() {
    if (process.env.NOTOPIA_AI_WORKFLOW_ADMISSIONS !== 'true') return;
    if (process.env.NOTOPIA_AI_WORKFLOW_ENABLED !== 'true')
      throw new Error('Workflow admissions require the Workflow host.');
    const redis = new Redis(usageConfig().redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
    try {
      await redis.connect();
      const inventory = await drainLegacy(this.database, redis);
      if (inventory.legacyRuns || inventory.legacyTasks)
        throw new Error(
          'Legacy assistant work remains. Stop old workers and explicitly drain before admissions.'
        );
    } finally {
      redis.disconnect();
    }
  }
}
