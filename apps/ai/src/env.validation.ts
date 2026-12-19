import { z } from 'zod';

export const envSchema = z.object({
  NOTOPIA_AI_WORKFLOW_ADMISSIONS: z.enum(['true', 'false']).default('false'),
  NOTOPIA_AI_WORKFLOW_ENABLED: z.enum(['true', 'false']).default('false'),
  NOTOPIA_AI_WORKFLOW_PORT: z.coerce.number().int().min(1024).max(65535).default(8087),
  NODE_ENV: z.enum(['test', 'production', 'development']).default('production'),
  NOTOPIA_AI_LOG_LEVEL: z
    .enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal'])
    .default('warn'),
  NOTOPIA_AI_PORT: z.coerce.number().default(8086),
  NOTOPIA_AI_DB_HOST: z.string().min(1),
  NOTOPIA_AI_DB_PORT: z.coerce.number().int().min(1).max(65535),
  NOTOPIA_AI_DB_USER: z.string().min(1),
  NOTOPIA_AI_DB_PASSWORD: z.string(),
  NOTOPIA_AI_DB_NAME: z.string().min(1),
  NOTOPIA_AI_KAFKA_BROKERS: z.string().min(1),
  NOTOPIA_AI_KAFKA_CLIENT_ID: z.string().min(1).default('ai'),
  NOTOPIA_AI_KAFKA_GROUP_ID: z.string().min(1).default('ai-workspace-cleanup'),
  NOTOPIA_AI_LLM_BASE_URL: z.string().default(''),
  NOTOPIA_AI_LLM_API_KEY: z.string().default(''),
  NOTOPIA_AI_LLM_MODEL: z.string().default('default'),
  NOTOPIA_AI_SERVICES_NOTE_GRPC_URL: z.string().default(''),
  NOTOPIA_AI_SERVICES_AUTHORIZATION_GRPC_URL: z.string().default(''),
  NOTOPIA_AI_SERVICES_BILLING_GRPC_URL: z.string().min(1),
  NOTOPIA_AI_REDIS_URL: z.string().url(),
  NOTOPIA_AI_REQUESTS_PER_MINUTE: z.coerce.number().int().positive().default(20),
  NOTOPIA_AI_CONCURRENT_STREAMS: z.coerce.number().int().positive().default(2),
  NOTOPIA_AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600000).default(120000),
  NOTOPIA_AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(4096),
  NOTOPIA_AI_MAX_STEPS: z.coerce.number().int().min(1).max(20).default(10),
  NOTOPIA_AI_MEILI_HOST: z.string().default(''),
  NOTOPIA_AI_MEILI_API_KEY: z.string().default(''),
});

export type Env = z.infer<typeof envSchema>;

export function validate(config: Record<string, unknown>) {
  return envSchema.parse(config);
}
