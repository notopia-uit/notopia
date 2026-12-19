import type { ConfigType } from '@nestjs/config';

import { EditorGenerationService } from '../../src/ai/editor-generation.service';
import { AiRequestContext } from '../../src/ai/request-context';
import type { AuthorizationService } from '../../src/authorization/authorization.service';
import type { BillingService } from '../../src/billing/billing.service';
import type { llmConfig, usageConfig } from '../../src/config.factory';
import type { NoteService } from '../../src/note/note.service';
import type { SearchService } from '../../src/search/search.service';
import type { UsageService } from '../../src/usage/usage.service';

export function createAiServices(
  llm: ConfigType<typeof llmConfig>,
  config: ConfigType<typeof usageConfig>,
  note: NoteService,
  search: SearchService,
  authorization: AuthorizationService,
  billing: BillingService,
  usage: UsageService
) {
  const context = new AiRequestContext(note, search, authorization);
  const editor = new EditorGenerationService(llm, config, context, billing, usage);
  return {
    editor,
    context,
    streamBlockNoteChat: editor.stream.bind(editor),
    resolveWorkspace: context.resolveWorkspace.bind(context),
  };
}
