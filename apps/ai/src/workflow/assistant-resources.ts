import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { ClientProxyFactory, Transport } from '@nestjs/microservices';
import {
  AUTHORIZATION_PACKAGE_NAME,
  AUTHORIZATION_SERVICE_NAME,
  AuthorizationServiceService,
} from '@notopia-uit/pb/authorization';
import {
  BILLING_PACKAGE_NAME,
  BILLING_SERVICE_NAME,
  BillingServiceService,
} from '@notopia-uit/pb/billing';
import { NOTE_PACKAGE_NAME, NOTE_SERVICE_NAME, NoteServiceService } from '@notopia-uit/pb/note';
import type { wrapLanguageModel } from 'ai';
import { DataSource } from 'typeorm';

import type { ToolContext } from '../ai/tools/tool-context';
import { AuthorizationService } from '../authorization/authorization.service';
import { BillingService } from '../billing/billing.service';
import type { UsageConfig } from '../config';
import { getDatabaseConfig, llmConfig, servicesConfig, usageConfig } from '../config.factory';
import { createDatasourceOptions } from '../database/database.provider';
import { NoteService } from '../note/note.service';
import { SearchService } from '../search/search.service';
import { SessionRunsService } from '../sessions/session-runs.service';
import { UsageService } from '../usage/usage.service';
import type { AssistantOwner } from './assistant-state';
import { RunBindingService } from './run-binding.service';
import { WorkflowExecutionService } from './workflow-execution.service';

export interface AssistantResources {
  database: DataSource;
  config: UsageConfig;
  usage: UsageService;
  bindings: RunBindingService;
  runs: SessionRunsService;
  context: ToolContext;
  model: Parameters<typeof wrapLanguageModel>[0]['model'];
  billing: BillingService;
  close(): Promise<void>;
}

// Step-local clients: no application container or request context crosses the workflow boundary.
export async function assistantResources(
  owner: AssistantOwner,
  signal: AbortSignal
): Promise<AssistantResources> {
  signal.throwIfAborted();
  const services = servicesConfig();
  const config = usageConfig();
  const llm = llmConfig();
  const database = new DataSource(createDatasourceOptions({ databaseCfg: getDatabaseConfig() }));
  const noteGrpc = ClientProxyFactory.create({
    transport: Transport.GRPC,
    options: {
      package: NOTE_PACKAGE_NAME,
      packageDefinition: { [`${NOTE_PACKAGE_NAME}.${NOTE_SERVICE_NAME}`]: NoteServiceService },
      url: services.noteGrpcUrl,
    },
  });
  const authorizationGrpc = ClientProxyFactory.create({
    transport: Transport.GRPC,
    options: {
      package: AUTHORIZATION_PACKAGE_NAME,
      packageDefinition: {
        [`${AUTHORIZATION_PACKAGE_NAME}.${AUTHORIZATION_SERVICE_NAME}`]:
          AuthorizationServiceService,
      },
      url: services.authorizationGrpcUrl,
    },
  });
  const usage = new UsageService(config);
  const billingGrpc = ClientProxyFactory.create({
    transport: Transport.GRPC,
    options: {
      package: BILLING_PACKAGE_NAME,
      packageDefinition: {
        [`${BILLING_PACKAGE_NAME}.${BILLING_SERVICE_NAME}`]: BillingServiceService,
      },
      url: services.billingGrpcUrl,
    },
  });
  const close = async () => {
    usage.onModuleDestroy();
    noteGrpc.close();
    authorizationGrpc.close();
    billingGrpc.close();
    if (database.isInitialized) await database.destroy();
  };
  try {
    await database.initialize();
    const noteClient = new NoteService(noteGrpc);
    noteClient.onModuleInit();
    const authorization = new AuthorizationService(authorizationGrpc);
    authorization.onModuleInit();
    const billing = new BillingService(billingGrpc);
    billing.onModuleInit();
    return {
      database,
      config,
      usage,
      billing,
      bindings: new RunBindingService(database, new WorkflowExecutionService()),
      runs: new SessionRunsService(database),
      context: {
        userId: owner.userId,
        workspaceId: owner.workspaceId,
        noteClient,
        authorization,
        search: new SearchService(services),
        abortSignal: signal,
      },
      model: createOpenAICompatible({
        baseURL: llm.baseUrl,
        apiKey: llm.apiKey,
        name: 'llm',
      })(llm.model),
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
