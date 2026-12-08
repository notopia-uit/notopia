import { registerAs } from '@nestjs/config';

import {
  AppConfig,
  appConfigSchema,
  databaseConfigSchema,
  kafkaConfigSchema,
  LlmConfig,
  llmConfigSchema,
  ServicesConfig,
  servicesConfigSchema,
  usageConfigSchema,
} from './config';

export const APP_CONFIG = Symbol('APP_CONFIG');

export const LLM_CONFIG = Symbol('LLM_CONFIG');

export const SERVICES_CONFIG = Symbol('SERVICES_CONFIG');

// NOTE: ConfigService.get() needs the raw Symbol token (internalConfig is keyed
// by it), while @Inject() needs the factory KEY (`CONFIGURATION(...)` string).
// So: configService.get(SERVICES_CONFIG) but @Inject(servicesConfig.KEY).

export const appConfig = registerAs(APP_CONFIG, () =>
  appConfigSchema.parse({
    env: (process.env.NODE_ENV as AppConfig['env'] | undefined) ?? 'production',
    logLevel: (process.env.NOTOPIA_AI_LOG_LEVEL as AppConfig['logLevel'] | undefined) ?? 'warn',
    port: parseInt(process.env.NOTOPIA_AI_PORT ?? '8086', 10),
  } satisfies AppConfig)
);

export const DATABASE_CONFIG = Symbol('DATABASE_CONFIG');

export const getDatabaseConfig = () =>
  databaseConfigSchema.parse({
    host: process.env.NOTOPIA_AI_DB_HOST,
    port: Number(process.env.NOTOPIA_AI_DB_PORT),
    username: process.env.NOTOPIA_AI_DB_USER,
    password: process.env.NOTOPIA_AI_DB_PASSWORD,
    database: process.env.NOTOPIA_AI_DB_NAME,
  });

export const databaseConfig = registerAs(DATABASE_CONFIG, getDatabaseConfig);

export const KAFKA_CONFIG = Symbol('KAFKA_CONFIG');
export const kafkaConfig = registerAs(KAFKA_CONFIG, () =>
  kafkaConfigSchema.parse({
    clientId: process.env.NOTOPIA_AI_KAFKA_CLIENT_ID ?? 'ai',
    brokers: (process.env.NOTOPIA_AI_KAFKA_BROKERS ?? '').split(',').map((broker) => broker.trim()),
    groupId: process.env.NOTOPIA_AI_KAFKA_GROUP_ID ?? 'ai-workspace-cleanup',
  })
);

export const llmConfig = registerAs(LLM_CONFIG, () =>
  llmConfigSchema.parse({
    baseUrl: process.env.NOTOPIA_AI_LLM_BASE_URL!,
    apiKey: process.env.NOTOPIA_AI_LLM_API_KEY!,
    model: process.env.NOTOPIA_AI_LLM_MODEL ?? 'default',
  } satisfies LlmConfig)
);

export const servicesConfig = registerAs(SERVICES_CONFIG, () =>
  servicesConfigSchema.parse({
    noteGrpcUrl: process.env.NOTOPIA_AI_SERVICES_NOTE_GRPC_URL!,
    authorizationGrpcUrl: process.env.NOTOPIA_AI_SERVICES_AUTHORIZATION_GRPC_URL!,
    billingGrpcUrl: process.env.NOTOPIA_AI_SERVICES_BILLING_GRPC_URL!,
    meiliHost: process.env.NOTOPIA_AI_MEILI_HOST!,
    meiliApiKey: process.env.NOTOPIA_AI_MEILI_API_KEY ?? '',
  } satisfies ServicesConfig)
);

export const USAGE_CONFIG = Symbol('USAGE_CONFIG');
export const usageConfig = registerAs(USAGE_CONFIG, () =>
  usageConfigSchema.parse({
    redisUrl: process.env.NOTOPIA_AI_REDIS_URL!,
    requestsPerMinute: Number(process.env.NOTOPIA_AI_REQUESTS_PER_MINUTE ?? 20),
    concurrentStreams: Number(process.env.NOTOPIA_AI_CONCURRENT_STREAMS ?? 2),
    timeoutMs: Number(process.env.NOTOPIA_AI_TIMEOUT_MS ?? 120000),
    maxOutputTokens: Number(process.env.NOTOPIA_AI_MAX_OUTPUT_TOKENS ?? 4096),
    maxSteps: Number(process.env.NOTOPIA_AI_MAX_STEPS ?? 10),
  })
);
