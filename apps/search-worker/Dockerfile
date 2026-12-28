FROM node:26.13.1-alpine3.23 AS builder
ENV NODE_ENV=production
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
WORKDIR /app
# pnpm 12 rejects the pruned workspace_modules lockfile entries; 11.8.0 supports pnpm-workspace patches.
RUN npm install -g pnpm@11.8.0
COPY apps/search-worker/dist/ .
RUN test -s main.mjs && test -s seed.mjs && test -s telemetry.mjs && test -s instrumentation.mjs
RUN pnpm install --frozen-lockfile --prod
RUN OTEL_SDK_DISABLED=true node --import=./instrumentation.mjs --import=./telemetry.mjs -e ""
EXPOSE 8083
CMD ["node", "--import=./instrumentation.mjs", "--import=./telemetry.mjs", "main.mjs"]
