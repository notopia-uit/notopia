import './otel';
import { trace } from '@opentelemetry/api';
import pino from 'pino';

import { otelSdk } from './otel';
import { ConfigMeilisearch } from './seed';

const logger = pino();

function describeError(
  error: unknown,
  depth = 0
): {
  name: string;
  message: string;
  code?: string;
  cause?: unknown;
} {
  const apiKey = process.env.NOTOPIA_SEARCH_WORKER_MEILI_API_KEY;
  const redact = (value: string) => (apiKey ? value.replaceAll(apiKey, '[REDACTED]') : value);

  if (!(error instanceof Error)) {
    return { name: 'UnknownError', message: redact(String(error)) };
  }

  const code = 'code' in error && typeof error.code === 'string' ? error.code : undefined;
  const cause = error.cause && depth < 4 ? describeError(error.cause, depth + 1) : undefined;
  return { name: error.name, message: redact(error.message), code, cause };
}

async function main() {
  try {
    await trace.getTracer('search-worker').startActiveSpan('cli.seed', async (span) => {
      try {
        await ConfigMeilisearch();
      } finally {
        span.end();
      }
    });
  } catch (error) {
    logger.error({ error: describeError(error) }, 'Failed to configure Meilisearch');
    process.exitCode = 1;
  } finally {
    try {
      await otelSdk.shutdown();
    } catch (error) {
      logger.error({ error: describeError(error) }, 'Failed to shut down telemetry');
      process.exitCode = 1;
    }
  }
}

void main();
