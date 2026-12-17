import type { DataSourceOptions } from 'typeorm';
import type { BaseDataSourceOptions } from 'typeorm/data-source/BaseDataSourceOptions.js';

import type { DatabaseConfig } from '../config';
import { AiMessageEntity } from './entities/ai-message.entity';
import { AiRunEntity } from './entities/ai-run.entity';
import { AiSessionEntity } from './entities/ai-session.entity';
import { AiWorkflowCleanupEntity } from './entities/ai-workflow-cleanup.entity';

export const createDatasourceOptions = ({
  databaseCfg,
  logger = 'simple-console',
  logging = ['error'],
}: {
  databaseCfg: DatabaseConfig;
  logger?: BaseDataSourceOptions['logger'];
  logging?: BaseDataSourceOptions['logging'];
}) =>
  ({
    type: 'postgres',
    host: databaseCfg.host,
    port: databaseCfg.port,
    username: databaseCfg.username,
    password: databaseCfg.password,
    database: databaseCfg.database,
    entities: [AiSessionEntity, AiRunEntity, AiMessageEntity, AiWorkflowCleanupEntity],
    synchronize: false,
    migrationsRun: false,
    connectTimeoutMS: 3000,
    logging,
    logger,
  }) satisfies DataSourceOptions;
