import { Controller, Logger } from '@nestjs/common';
import { EventPattern, Payload } from '@nestjs/microservices';
import type { WorkspaceDeletedIntegrationEvent } from '@notopia-uit/api-share-gen';
import { z } from 'zod';

import { SessionsService } from './sessions.service';

export const WORKSPACE_DELETED_TOPIC = 'events.integration.note.workspace.deleted';
const workspaceDeletedSchema = z.object({ id: z.uuid() });

@Controller()
export class WorkspaceDeletedController {
  private readonly logger = new Logger(WorkspaceDeletedController.name);

  constructor(private readonly sessions: SessionsService) {}

  @EventPattern(WORKSPACE_DELETED_TOPIC)
  async onWorkspaceDeleted(@Payload() payload: unknown): Promise<void> {
    const parsed = workspaceDeletedSchema.safeParse(payload);
    if (!parsed.success) {
      // A poison event cannot become valid on retry; do not log its untrusted content.
      this.logger.error('Ignoring invalid workspace-deleted event');
      return;
    }
    const event: WorkspaceDeletedIntegrationEvent = parsed.data;
    await this.sessions.purgeWorkspace(event.id);
    this.logger.log({ workspaceId: event.id }, 'Purged workspace AI sessions');
  }
}
