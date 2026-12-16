// oxfmt-ignore
import './otel';
// oxfmt-ignore
import 'reflect-metadata';

import { Module, OnModuleInit } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { OpenTelemetryModule } from 'nestjs-otel';
import { Logger, LoggerModule } from 'nestjs-pino';
import pretty from 'pino-pretty';

import { AiModule } from './ai/ai.module';
import { serializeAiError } from './common/error-serializer';
import type { AppConfig, LlmConfig } from './config';
import {
  APP_CONFIG,
  LLM_CONFIG,
  appConfig,
  databaseConfig,
  kafkaConfig,
  llmConfig,
  servicesConfig,
  usageConfig,
} from './config.factory';
import { DatabaseModule } from './database/database.module';
import { validate } from './env.validation';
import { HealthController } from './health.controller';
import { SessionsModule } from './sessions/sessions.module';
import { WorkflowHost } from './workflow/workflow-host';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate,
      load: [appConfig, databaseConfig, kafkaConfig, llmConfig, servicesConfig, usageConfig],
    }),
    OpenTelemetryModule.forRoot({
      metrics: {
        hostMetrics: true,
      },
    }),
    LoggerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const appCfg = configService.get<AppConfig>(APP_CONFIG);
        if (!appCfg) {
          throw new Error('APP_CONFIG not found');
        }
        return {
          pinoHttp: {
            level: appCfg.logLevel,
            stream:
              appCfg.env !== 'production'
                ? pretty({ colorize: true, ignore: 'pid,hostname' })
                : undefined,
            serializers: {
              err: serializeAiError,
            },
          },
        };
      },
    }),
    DatabaseModule,
    AiModule,
    SessionsModule,
  ],
  controllers: [HealthController],
  providers: [WorkflowHost],
})
export class AppModule implements OnModuleInit {
  constructor(
    private readonly configService: ConfigService,
    private readonly logger: Logger
  ) {}

  onModuleInit() {
    this.logger.log(
      {
        app: this.configService.get(APP_CONFIG),
        llm: {
          ...this.configService.get(LLM_CONFIG),
          apiKey: '***',
        } satisfies Partial<LlmConfig>,
      },
      'Application configuration loaded'
    );
  }
}
