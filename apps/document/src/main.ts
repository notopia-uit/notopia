// oxfmt-ignore
import '@notopia-uit/lib/yjs';
// oxfmt-ignore
import 'reflect-metadata';

import { type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';

import { AppModule } from './app.module';
import { GlobalExceptionFilter } from './common';
import { getKafkaConfig } from './config';
import { AppConfig } from './config';
import { APP_CONFIG } from './config';
import { otelSdk } from './otel';

let app: INestApplication | undefined;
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
  app = await NestFactory.create(AppModule, { bufferLogs: true, abortOnError: false });
  const onSignal = () => void close();
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  app.connectMicroservice({
    useFactory: getKafkaConfig,
    inject: [ConfigService],
  });
  const logger = app.get(Logger);
  const configService = app.get(ConfigService);
  app.useLogger(logger);
  app.useGlobalFilters(new GlobalExceptionFilter(logger));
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
