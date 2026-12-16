import { NestLocalBuilder } from '@workflow/nest/builder';

process.chdir(import.meta.dirname + '/..');
await new NestLocalBuilder({
  workingDir: process.cwd(),
  dirs: ['src/workflow'],
  outDir: process.cwd() + '/dist/.nestjs/workflow',
  sourcemap: false,
}).build();
