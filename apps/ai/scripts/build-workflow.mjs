import { NestLocalBuilder } from '@workflow/nest/builder';
import { resolve } from 'node:path';

class WorkspaceBuilder extends NestLocalBuilder {
  constructor(options) {
    super(options);
    // Shared workspace packages must be bundled, not emitted as Node-unsafe ESM imports.
    this.config.moduleSpecifierRoot = resolve(options.workingDir, '../..');
  }
}

process.chdir(import.meta.dirname + '/..');
await new WorkspaceBuilder({
  workingDir: process.cwd(),
  dirs: ['src/workflow'],
  outDir: process.cwd() + '/dist/.nestjs/workflow',
  sourcemap: false,
}).build();
