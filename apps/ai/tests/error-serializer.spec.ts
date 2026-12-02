import { ForbiddenException } from '@nestjs/common';
import pinoHttp from 'pino-http';
import { describe, expect, it } from 'vitest';

import { serializeAiError } from '../src/common/error-serializer';

describe('AI error logging', () => {
  it('preserves the actual error through pino-http serializer wrapping', () => {
    let output = '';
    const logger = pinoHttp(
      { serializers: { err: serializeAiError } },
      {
        write: (line: string) => {
          output += line;
        },
      }
    );
    logger.logger.error(
      { err: new Error('Only one target handoff is allowed per step') },
      'Assistant task stopped'
    );
    expect(JSON.parse(output).err).toMatchObject({
      type: 'Error',
      message: 'Only one target handoff is allowed per step',
      stack: expect.stringContaining('Only one target handoff'),
    });
  });

  it('preserves authorization status without dumping arbitrary error fields', () => {
    let output = '';
    const logger = pinoHttp(
      { serializers: { err: serializeAiError } },
      {
        write: (line: string) => {
          output += line;
        },
      }
    );
    const error = Object.assign(new ForbiddenException('Access denied'), { apiKey: 'secret' });
    logger.logger.error({ err: error }, 'Assistant task stopped');
    expect(JSON.parse(output).err).toMatchObject({ status: 403, message: 'Access denied' });
    expect(output).not.toContain('secret');
  });
});
