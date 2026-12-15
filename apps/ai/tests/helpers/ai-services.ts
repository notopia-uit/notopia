import type { ConfigType } from '@nestjs/config';

import { AiService } from '../../src/ai/ai.service';
import { AssistantApprovalService } from '../../src/ai/approval/approval.service';
import { AssistantAdmissionService } from '../../src/ai/assistant-admission.service';
import { AssistantCancellationService } from '../../src/ai/assistant-cancellation.service';
import { AssistantResultsService } from '../../src/ai/assistant-results.service';
import { AssistantRuntime } from '../../src/ai/assistant-runtime';
import { EditorGenerationService } from '../../src/ai/editor-generation.service';
import { AiRequestContext } from '../../src/ai/request-context';
import type { AuthorizationService } from '../../src/authorization/authorization.service';
import type { BillingService } from '../../src/billing/billing.service';
import type { llmConfig, usageConfig } from '../../src/config.factory';
import type { NoteService } from '../../src/note/note.service';
import type { SearchService } from '../../src/search/search.service';
import type { SessionRunsService } from '../../src/sessions/session-runs.service';
import type { SessionsService } from '../../src/sessions/sessions.service';
import { AssistantTaskService } from '../../src/usage/assistant-task.service';
import type { UsageService } from '../../src/usage/usage.service';

export function createAiServices(
  llm: ConfigType<typeof llmConfig>,
  config: ConfigType<typeof usageConfig>,
  note: NoteService,
  search: SearchService,
  authorization: AuthorizationService,
  billing: BillingService,
  usage: UsageService,
  tasks = new AssistantTaskService(usage),
  runs?: SessionRunsService,
  sessions?: SessionsService
) {
  const context = new AiRequestContext(note, search, authorization);
  const editor = new EditorGenerationService(llm, config, context, billing, usage);
  const runtime = new AssistantRuntime(llm, config, tasks, runs);
  const admission = new AssistantAdmissionService(
    config,
    context,
    billing,
    usage,
    tasks,
    runtime,
    runs,
    sessions
  );
  const results = new AssistantResultsService(runtime, tasks, usage, context, runs, sessions);
  const cancellation = new AssistantCancellationService(tasks, runs, sessions);
  const approval =
    runs && sessions
      ? new AssistantApprovalService(runtime, tasks, usage, context, runs, sessions)
      : undefined;
  const legacy = new AiService(editor, admission, results, cancellation);
  return {
    editor,
    admission,
    results,
    cancellation,
    approval,
    runtime,
    context,
    streamRequest: legacy.streamRequest.bind(legacy),
    streamSessionRequest: admission.createRun.bind(admission),
    streamBlockNoteChat: editor.stream.bind(editor),
    resolveWorkspace: context.resolveWorkspace.bind(context),
  };
}
