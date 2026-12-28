// oxfmt-ignore
import 'reflect-metadata';

import { type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';

import { AppModule } from './app.module';
import { AppConfig } from './config';
import { APP_CONFIG } from './config.factory';
import { KafkaConsumerState } from './health';
import { getKafkaConfig } from './kafka.config';
import { TrackedKafkaServer } from './kafka.server';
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
  const configService = app.get(ConfigService);
  const state = app.get(KafkaConsumerState);
  app.connectMicroservice({
    strategy: new TrackedKafkaServer(getKafkaConfig(configService).options!, state),
  });
  const appConfig = configService.get<AppConfig>(APP_CONFIG);
  if (!appConfig) {
    throw new Error('APP_CONFIG not found');
  }
  const port = appConfig.port;
  const logger = app.get(Logger);
  app.useLogger(logger);
  await app.listen(port);
  void app.startAllMicroservices().catch((error: unknown) => {
    logger.error(error, 'Failed to start Kafka microservice');
  });
}

bootstrap().catch(async (err) => {
  console.error('Failed to start application', err);
  await close();
  process.exit(1);
});
