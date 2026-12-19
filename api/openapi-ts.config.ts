import { defineConfig } from '@hey-api/openapi-ts';

export default defineConfig({
  input: ['./bundled/openapi.json'],
  output: '../packages/api-gen/src/',
  parser: {
    hooks: {
      operations: {
        getKind: (operation) => {
          // NOTE: Skip creating react query hook
          if (
            (operation.method === 'get' &&
              operation.path ===
                '/ai/workspaces/{workspaceId}/sessions/{sessionId}/runs/{runId}/events') ||
            (operation.method === 'post' &&
              (operation.path === '/ai/editor/generations' ||
                operation.path === '/ai/workspaces/{workspaceId}/sessions/{sessionId}/runs' ||
                operation.path ===
                  '/ai/workspaces/{workspaceId}/sessions/{sessionId}/runs/{runId}/client-results'))
          ) {
            return [];
          }
          return undefined;
        },
      },
    },
  },
  plugins: [
    {
      name: '@hey-api/client-next',
      includeInEntry: true,
    },
    '@hey-api/transformers',
    {
      name: '@hey-api/typescript',
      enums: 'javascript',
      includeInEntry: true,
    },
    'zod',
    {
      name: '@hey-api/sdk',
      validator: false, // temp: because our fixture data bruh the id
      transformer: true,
    },
    {
      name: '@tanstack/react-query',
      queryKeys: true,
      useQuery: true,
      useMutation: true,
      exportFromIndex: true,
    },
  ],
});
