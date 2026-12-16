import { createRequire, isBuiltin } from 'module';
import { execFileSync } from 'node:child_process';
import { join } from 'path';

import { NxAppRspackPlugin } from '@nx/rspack/app-plugin.js';
import { RsdoctorRspackPlugin } from '@rsdoctor/rspack-plugin';
import type { Configuration } from '@rspack/cli';
import rspack, { type DevTool } from '@rspack/core';
// import { RunScriptWebpackPlugin } from 'run-script-webpack-plugin';

const require = createRequire(import.meta.url);
const __dirname = import.meta.dirname;

// Externals: externalize everything by default, bundle ONLY what can't be loaded
// natively. Nx's `externalDependencies` option can't express this (its array is an
// exact-match allowlist and it hard-overwrites `config.externals`), so we pass
// `externalDependencies: 'none'` to Nx (→ empty externals) and set our own
// externals function in a trailing plugin (ExternalizePlugin) that runs after Nx.
//
// Keeping deps external is what lets OpenTelemetry's require-in-the-middle patch
// them at runtime (pino → logs; kafkajs/nestjs → spans) and keeps the bundle
// small.
//
// What MUST be bundled is the blocknote editor cluster — these can't be loaded
// natively as external CommonJS requires, so rspack has to compile them in:
//   - @blocknote/*                 broken require()-condition build ("Code.extend
//                                  is not a function").
//   - prosemirror-* / @handlewithcare/* / @tiptap/*   ESM editor packages; some
//                                  ship no CJS "exports" main, so a native
//                                  require() throws (No "exports" main defined).
//   - yjs / y-* / lib0             CRDT identity — one shared instance.
//   - react / react-dom / scheduler / @floating-ui   blocknote's view deps.
//   - @bufbuild/protobuf           type-registry singleton.
//   - @notopia-uit/*               workspace libs — they import @blocknote, so if
//                                  left external their native require('@blocknote')
//                                  would hit the same crash.
//   - tslib / @swc/helpers         tiny transpile runtimes — always inline.
// EVERYTHING ELSE is externalized: backend infra (nestjs, rxjs, kafkajs, pino,
// @opentelemetry/*) AND blocknote's dual-package leaf deps (the unified/remark/
// mdast markdown stack) — they load fine natively. Keeping them external is what
// lets OpenTelemetry's require-in-the-middle patch pino (logs) and kafkajs/nestjs.
// Deps of an already-bundled third-party module are bundled too (transitively):
// under pnpm isolated they're not resolvable from dist/ (e.g. prosemirror-model →
// orderedmap). jsdom is the exception — bundling it drops its xhr-sync-worker file.
const keepExternal: RegExp[] = [/^jsdom(\/|$)/];

const keepBundled: RegExp[] = [
  /^@blocknote\//,
  /^prosemirror-/,
  /^@handlewithcare\//,
  /^@tiptap\//,
  /^yjs$/,
  /^y-protocols(\/|$)/,
  /^y-prosemirror$/,
  /^lib0(\/|$)/,
  /^react$/,
  /^react-dom(\/|$)/,
  /^scheduler(\/|$)/,
  /^@floating-ui\//,
  /^@bufbuild\/protobuf/,
  /^@notopia-uit\//,
  /^tslib$/,
  /^@swc\/helpers/,
];

class ExternalizePlugin {
  apply(compiler: rspack.Compiler) {
    // Overwrite the externals Nx set (it hard-assigns `config.externals`). Runs
    // after NxAppRspackPlugin because it sits later in the `plugins` array.
    compiler.options.externals = [
      ({ request, contextInfo }, callback) => {
        // App code, path aliases (@/, @database, #/) and node builtins → bundle.
        if (
          !request ||
          /^[./]/.test(request) ||
          request.startsWith('@/') ||
          request.startsWith('@database') ||
          request.startsWith('#/') ||
          isBuiltin(request)
        ) {
          return callback();
        }
        if (keepExternal.some((re) => re.test(request))) {
          return callback(undefined, `commonjs ${request}`);
        }
        return contextInfo?.issuer?.includes('/node_modules/') ||
          keepBundled.some((re) => re.test(request))
          ? callback()
          : callback(undefined, `commonjs ${request}`);
      },
    ];
  }
}

class WorkflowBundlesPlugin {
  apply(compiler: rspack.Compiler) {
    for (const rule of compiler.options.module.rules) {
      if (rule && typeof rule === 'object') {
        rule.exclude = rule.exclude ? [rule.exclude, /\.workflow\.ts$/] : /\.workflow\.ts$/;
      }
    }
    compiler.options.module.rules.unshift({
      test: /\.workflow\.ts$/,
      loader: join(__dirname, 'workflow-loader.cjs'),
      type: 'javascript/auto',
    });
    compiler.hooks.afterEmit.tap('WorkflowBundlesPlugin', () => {
      execFileSync(process.execPath, [join(__dirname, 'scripts/build-workflow.mjs')], {
        stdio: 'inherit',
      });
    });
  }
}

const isEsm = false;
const tsConfigFile = join(__dirname, 'tsconfig.app.json');

const NODE_ENV = process.env['NODE_ENV'] || 'development';
const isDev = NODE_ENV === 'development';
const useHmr = false; // because nx handle that. But it isn't nicely I guess, it stop the whole process

const devTool: DevTool = isDev ? 'source-map' : false;
const lazyImports = new Set([
  '@aws-sdk/credential-providers',
  '@google-cloud/spanner',
  '@mongodb-js/zstd',
  '@nestjs/core',
  '@nestjs/microservices',
  '@nestjs/microservices/microservices-module',
  '@nestjs/platform-express',
  '@nestjs/websockets',
  '@nestjs/websockets/socket-module',
  '@opentelemetry/winston-transport',
  '@sap/hana-client',
  '@sap/hana-client/extension/Stream',
  'amqp-connection-manager',
  'amqplib',
  'aws4',
  'better-sqlite3',
  'bson-ext',
  'bufferutil',
  'cache-manager',
  'canvas',
  'class-transformer',
  'class-validator',
  'file-type',
  'gcp-metadata',
  'hiredis',
  'ioredis',
  'kafkajs',
  'kerberos',
  'long',
  'mongodb',
  'mongodb-client-encryption',
  'mqtt',
  'mssql',
  'mysql',
  'mysql2',
  'nats',
  'oracledb',
  'pg-native',
  'pg-query-stream',
  'react-native-sqlite-storage',
  'redis',
  'snappy',
  'snappy/package.json',
  'socket.io-adapter',
  'spanner',
  'sql.js',
  'sqlite3',
  'typeorm-aurora-data-api-driver',
  'utf-8-validate',
]);

const config: Configuration = {
  target: 'node',
  devtool: isDev ? 'source-map' : false,
  entry: {
    main: useHmr ? ['@rspack/core/hot/poll?1000', './src/main.ts'] : './src/main.ts',
    migrate: './src/migrate.ts',
    'workflow-check': './src/workflow-check.ts',
  },
  output: {
    module: isEsm,
    path: join(__dirname, './dist'),
    chunkFormat: isEsm ? 'module' : 'array-push',
    filename: `[name].${isEsm ? 'm' : 'c'}js`,
    chunkFilename: '[name].[contenthash].js',
  },
  experiments: {
    outputModule: isEsm,
  },
  externalsPresets: { node: true },
  optimization: {
    minimizer: [
      new rspack.SwcJsMinimizerRspackPlugin({
        minimizerOptions: {
          compress: {
            keep_classnames: true,
            keep_fnames: true,
          },
          mangle: {
            keep_classnames: true,
            keep_fnames: true,
          },
        },
      }),
    ],
  },
  module: {
    rules: [
      {
        test: /\.tsx?$/,
        use: [
          {
            loader: 'builtin:swc-loader',
            options: {
              detectSyntax: 'auto',
              jsc: {
                parser: {
                  syntax: 'typescript',
                  decorators: true,
                },
                transform: {
                  legacyDecorator: true,
                  decoratorMetadata: true,
                },
                target: 'esnext',
              },
            },
          },
        ],
        exclude: [/node_modules/, /\.workflow\.ts$/],
        type: isEsm ? ('javascript/esm' as const) : ('javascript/auto' as const),
      },
      {
        test: /\.node$/,
        use: [
          {
            loader: 'node-loader',
            options: {
              name: '[path][name].[ext]',
            },
          },
        ],
      },
    ],
  },
  resolve: {
    extensions: ['.tsx', '.ts', '.js'],
    extensionAlias: isEsm
      ? {
          '.js': ['.ts', '.js'],
          '.mjs': ['.mts', '.mjs'],
        }
      : undefined,
    tsConfig: tsConfigFile,
    alias: {
      '@': join(__dirname, 'src'),
      '@database': join(__dirname, 'database'),
    },
  },
  plugins: [
    new NxAppRspackPlugin({
      tsConfig: tsConfigFile,
      main: 'apps/ai/src/main.ts',
      optimization: !isDev,
      sourceMap: devTool,
      generatePackageJson: true,
      externalDependencies: 'none',
    }),
    new ExternalizePlugin(),
    new WorkflowBundlesPlugin(),
    new rspack.NormalModuleReplacementPlugin(/file-type$/, require.resolve('./stub.js')),
    new rspack.IgnorePlugin({
      checkResource(resource) {
        if (!lazyImports.has(resource)) {
          return false;
        }
        try {
          require.resolve(resource, { paths: [process.cwd()] });
          return false;
        } catch {
          return true;
        }
      },
    }),
    useHmr && new rspack.HotModuleReplacementPlugin(),
    // isDev && new RunScriptWebpackPlugin({ name: 'main.cjs', autoRestart: false }),
    process.env.RSDOCTOR === 'true' ? new RsdoctorRspackPlugin() : undefined,
  ],
  devServer: {
    allowedHosts: 'all',
  },
};

export default config;
