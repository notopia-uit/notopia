import { status } from '@grpc/grpc-js';
import { type ClientGrpc } from '@nestjs/microservices';
import { WorkspaceItemPermission } from '@notopia-uit/pb/authorization';
import { of } from 'rxjs';

import { NoteService } from '../note/note.service';
import { AuthorizationService } from './authorization.service';

describe('AuthorizationService.hasNotePermission', () => {
  it('returns false for a non-member instead of failing', async () => {
    const noteService = {
      getWorkspaceByNote: vi
        .fn<NoteService['getWorkspaceByNote']>()
        .mockRejectedValue({ code: status.PERMISSION_DENIED }),
    };
    const service = new AuthorizationService(
      {} as ClientGrpc,
      noteService as unknown as NoteService
    );
    await expect(
      service.hasNotePermission({ memberId: 'u1', documentId: 'd1', permission: 'write' })
    ).resolves.toBe(false);
  });
});

describe('AuthorizationService.hasWorkspaceItemPermission', () => {
  it('returns false for a non-member using the boolean permission RPC', async () => {
    const hasWorkspaceItemPermission = vi.fn().mockReturnValue(of({ hasPermission: false }));
    const client = { getService: () => ({ hasWorkspaceItemPermission }) };
    const service = new AuthorizationService(client as unknown as ClientGrpc, {} as NoteService);
    service.onModuleInit();
    await expect(
      service.hasWorkspaceItemPermission({ memberId: 'u1', workspaceId: 'w1', permission: 'read' })
    ).resolves.toBe(false);
    expect(hasWorkspaceItemPermission).toHaveBeenCalledWith({
      memberId: 'u1',
      workspaceId: 'w1',
      permission: WorkspaceItemPermission.WORKSPACE_ITEM_PERMISSION_READ,
    });
  });
});
