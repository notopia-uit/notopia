import base from '../../../../packages/ui/tests/browser/vite.config.mts';

export default {
  ...base,
  resolve: {
    ...base.resolve,
    alias: [
      { find: /^next\/navigation$/, replacement: new URL('./next-navigation.ts', import.meta.url).pathname },
      { find: /^@lib\/(.*)$/, replacement: new URL('../../lib/', import.meta.url).pathname + '$1' },
      ...base.resolve!.alias as [],
    ],
  },
  server: { host: '127.0.0.1', port: 5190, strictPort: true },
};
