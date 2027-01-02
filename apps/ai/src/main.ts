// oxfmt-ignore
import 'reflect-metadata';

import { OpenTelemetry } from '@ai-sdk/otel';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { registerTelemetry } from 'ai';
import { Logger } from 'nestjs-pino';

import { AppModule } from './app.module';
import { AiExceptionFilter } from './common/ai-error';
import { AppConfig } from './config';
import { APP_CONFIG } from './config.factory';
import { getKafkaConfig } from './kafka.config';
import { otelSdk } from './otel';

if (process.env.OTEL_SDK_DISABLED !== 'true') {
  registerTelemetry(new OpenTelemetry());
}

let app: NestExpressApplication | undefined;
let shutdown: Promise<void> | undefined;

function close() {
  shutdown ??= (async () => {
    try {
      await app?.close();
    } catch (error) {
      console.error('Application shutdown failed', error);
      process.exitCode = 1;
    } finally {
      try {
        await otelSdk.shutdown();
      } catch (error) {
        console.error('Telemetry shutdown failed', error);
        process.exitCode = 1;
      }
    }
  })();
  return shutdown;
}

async function bootstrap() {
  app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    bodyParser: false,
    abortOnError: false,
  });
  const onSignal = () => void close();
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  const logger = app.get(Logger);
  const configService = app.get(ConfigService);
  app.connectMicroservice({
    useFactory: getKafkaConfig,
    inject: [ConfigService],
  });
  app.useLogger(logger);
  app.useBodyParser('json', { limit: 512000 });
  app.useGlobalFilters(new AiExceptionFilter());
  const appConfig = configService.get<AppConfig>(APP_CONFIG);
  if (!appConfig) {
    throw new Error('APP_CONFIG not found');
  }
  const port = appConfig.port;
  await app.startAllMicroservices();
  await app.listen(port);
}

bootstrap().catch(async (err) => {
  console.error('Failed to start application', err);
  await close();
  process.exit(1);
});
