import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { register } from 'import-in-the-middle/register-hooks.mjs';

const sdkDisabled = process.env.OTEL_SDK_DISABLED === 'true';
if (!sdkDisabled && !process.env.OTEL_NODE_ENABLED_INSTRUMENTATIONS) {
  process.env.OTEL_NODE_ENABLED_INSTRUMENTATIONS = 'grpc,http,kafkajs,pino,pg,runtime-node';
}

if (!sdkDisabled) {
  register();
}

export const otelSdk = new NodeSDK({
  instrumentations: sdkDisabled ? [] : [getNodeAutoInstrumentations()],
});

otelSdk.start();
