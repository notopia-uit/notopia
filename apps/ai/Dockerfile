FROM node:26.13.1-alpine3.23 AS builder
ENV NODE_ENV=production
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
WORKDIR /app
RUN npm install -g pnpm@10.33.2
COPY apps/ai/dist/package.json apps/ai/dist/pnpm-lock.yaml apps/ai/dist/pnpm-workspace.yaml ./
COPY apps/ai/dist/workspace_modules/ ./workspace_modules/
RUN pnpm install --frozen-lockfile --prod
COPY apps/ai/dist/ .
RUN test -s main.cjs && test -s migrate.cjs && test -s workflow-check.cjs \
    && test -s .nestjs/workflow/manifest.json \
    && test -s .nestjs/workflow/workflows.mjs \
    && test -s .nestjs/workflow/steps.mjs
RUN node -e "for (const name of ['typeorm', 'pg', 'kafkajs']) require.resolve(name)"
EXPOSE 8086
CMD ["node", "main.cjs"]
