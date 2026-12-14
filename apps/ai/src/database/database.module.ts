import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { migrations } from '../../database/migrations';
import type { DatabaseConfig } from '../config';
import { DATABASE_CONFIG } from '../config.factory';
import { createDatasourceOptions } from './database.provider';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const databaseCfg = configService.get<DatabaseConfig>(DATABASE_CONFIG);
        if (!databaseCfg) {
          throw new Error('DATABASE_CONFIG not found');
        }
        return { ...createDatasourceOptions({ databaseCfg }), migrations };
      },
    }),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}
