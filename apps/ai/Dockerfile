FROM node:26.13.1-alpine3.23 AS builder
ENV NODE_ENV=production
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
WORKDIR /app
RUN npm install -g pnpm@12.14.0
COPY apps/ai/dist/ .
RUN test -s main.mjs && test -s migrate.mjs && test -s telemetry.mjs && test -s instrumentation.mjs
# Nx's pruned lockfile omits peer metadata for local file: packages; refresh it before the frozen install.
RUN pnpm install --prod --lockfile-only --ignore-scripts
RUN pnpm install --frozen-lockfile --prod
RUN OTEL_SDK_DISABLED=true node --import=./instrumentation.mjs --import=./telemetry.mjs --input-type=module -e "for (const name of ['typeorm', 'pg', 'kafkajs']) await import(name)"
EXPOSE 8086
CMD ["node", "--import=./instrumentation.mjs", "--import=./telemetry.mjs", "main.mjs"]
