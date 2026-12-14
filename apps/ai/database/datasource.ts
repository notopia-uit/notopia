import 'reflect-metadata';
import { DataSource } from 'typeorm';

import { getDatabaseConfig } from '../src/config.factory';
import { createDatasourceOptions } from '../src/database/database.provider';
import { migrations } from './migrations';

export default new DataSource({
  ...createDatasourceOptions({ databaseCfg: getDatabaseConfig() }),
  migrations,
});
