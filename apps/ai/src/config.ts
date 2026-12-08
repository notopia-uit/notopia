import { z } from 'zod';

export const appConfigSchema = z.object({
  env: z.enum(['test', 'production', 'development']),
  logLevel: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']),
  port: z.number().int().min(1).max(65535),
});
export type AppConfig = z.infer<typeof appConfigSchema>;

export const databaseConfigSchema = z.object({
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  username: z.string().min(1),
  password: z.string(),
  database: z.string().min(1),
});
export type DatabaseConfig = z.infer<typeof databaseConfigSchema>;

export const kafkaConfigSchema = z.object({
  clientId: z.string().min(1),
  brokers: z.array(z.string().min(1)).min(1),
  groupId: z.string().min(1),
});
export type KafkaConfig = z.infer<typeof kafkaConfigSchema>;

export const llmConfigSchema = z.object({
  baseUrl: z.string().url('baseUrl must be a full URL including http:// or https://'),
  apiKey: z.string(),
  model: z.string().min(1),
});
export type LlmConfig = z.infer<typeof llmConfigSchema>;

export const servicesConfigSchema = z.object({
  noteGrpcUrl: z.string().min(1, 'noteGrpcUrl must not be empty'),
  authorizationGrpcUrl: z.string().min(1, 'authorizationGrpcUrl must not be empty'),
  billingGrpcUrl: z.string().min(1),
  meiliHost: z.string().url('meiliHost must be a full URL including http:// or https://'),
  meiliApiKey: z.string(),
});
export type ServicesConfig = z.infer<typeof servicesConfigSchema>;

export const usageConfigSchema = z.object({
  redisUrl: z.string().url(),
  requestsPerMinute: z.number().int().positive().default(20),
  concurrentStreams: z.number().int().positive().default(2),
  timeoutMs: z.number().int().min(1000).max(600000).default(120000),
  maxOutputTokens: z.number().int().positive().default(4096),
  maxSteps: z.number().int().min(1).max(20).default(10),
});
export type UsageConfig = z.infer<typeof usageConfigSchema>;
