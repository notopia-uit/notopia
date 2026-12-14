import 'reflect-metadata';
import { DataSource } from 'typeorm';

import { migrations } from '../database/migrations';
import { getDatabaseConfig } from './config.factory';
import { createDatasourceOptions } from './database/database.provider';

async function main() {
  let datasource: DataSource | undefined;
  try {
    datasource = new DataSource({
      ...createDatasourceOptions({ databaseCfg: getDatabaseConfig() }),
      migrations,
    });
    await datasource.initialize();
    const applied = await datasource.runMigrations({ transaction: 'all' });
    for (const migration of applied) {
      console.info({ migration: migration.name }, 'Migration applied');
    }
  } catch (error) {
    console.error('AI migration failed', error);
    process.exitCode = 1;
  } finally {
    try {
      if (datasource?.isInitialized) await datasource.destroy();
    } catch (error) {
      console.error('AI migration datasource shutdown failed', error);
      process.exitCode = 1;
    }
  }
}

void main();
