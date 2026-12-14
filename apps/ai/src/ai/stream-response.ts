import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { pipeUIMessageStreamToResponse, type UIMessageChunk } from 'ai';
import type { Response } from 'express';

import { AiError } from '#/common/ai-error';
import { usageConfig } from '#/config.factory';

@Injectable()
export class AiStreamResponse {
  constructor(@Inject(usageConfig.KEY) private readonly config: ConfigType<typeof usageConfig>) {}

  async respond(
    res: Response,
    generate: (signal: AbortSignal) => Promise<ReadableStream<UIMessageChunk> | null>
  ) {
    const abort = new AbortController();
    const timer = setTimeout(
      () => abort.abort(new AiError(504, 'aiRequestTimeout', 'The AI request timed out.')),
      this.config.timeoutMs
    );
    const close = () => {
      clearTimeout(timer);
      if (!res.writableFinished) abort.abort();
    };
    res.once('close', close);
    try {
      const stream = await generate(abort.signal);
      if (!stream) {
        res.status(204).end();
        return;
      }
      if (abort.signal.aborted) {
        await stream.cancel();
        return;
      }
      await pipeUIMessageStreamToResponse({ response: res, stream });
    } finally {
      clearTimeout(timer);
      res.off('close', close);
    }
  }
}
