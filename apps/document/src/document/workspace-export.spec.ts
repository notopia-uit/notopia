import type { MySchema } from '@blocknote/core';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { ClientKafka } from '@nestjs/microservices';
import type { DataSource, Repository } from 'typeorm';
import { vi } from 'vitest';

import type { AuthorizationService } from '../authorization/authorization.service';
import type { HocuspocusService } from '../hocuspocus';
import type { NoteService } from '../note';
import type { StorageService } from '../storage/storage.service';
import { DocumentApi } from './document.api';
import type { DocumentEntity } from './document.entity';
import { DocumentService } from './document.service';

const workspaceId = '01800000-0000-7000-8000-000000000001';
const first = '01800000-0000-7000-8000-000000000002';
const second = '01800000-0000-7000-8000-000000000003';
const req = {
  user: { id: 'user' },
  res: { status: vi.fn(), setHeader: vi.fn() },
} as unknown as Request;

function apiSetup() {
  const documents = { getWorkspaceExportContent: vi.fn().mockResolvedValue({ notes: [] }) };
  const authorization = {
    hasWorkspaceItemPermission: vi.fn().mockResolvedValue(true),
  };
  const notes = { getWorkspaceByNote: vi.fn().mockResolvedValue({ id: workspaceId }) };
  const api = new DocumentApi(
    documents as unknown as DocumentService,
    {} as HocuspocusService,
    authorization as unknown as AuthorizationService,
    notes as unknown as NoteService
  );
  return { api, documents, authorization, notes };
}

describe('workspace export authorization', () => {
  it('accepts read permission and verifies every note before fetching', async () => {
    const { api, documents, authorization, notes } = apiSetup();
    await api.getWorkspaceExportContent(workspaceId, { noteIds: [first, second] }, req);
    expect(authorization.hasWorkspaceItemPermission).toHaveBeenCalledWith({
      memberId: 'user',
      workspaceId,
      permission: 'read',
    });
    expect(notes.getWorkspaceByNote).toHaveBeenCalledTimes(2);
    expect(documents.getWorkspaceExportContent).toHaveBeenCalledWith([first, second]);
    expect(
      (req as unknown as { res: { status: ReturnType<typeof vi.fn> } }).res.status
    ).toHaveBeenCalledWith(200);
  });

  it('rejects missing read permission before fetching', async () => {
    const { api, documents, authorization, notes } = apiSetup();
    authorization.hasWorkspaceItemPermission.mockResolvedValue(false);
    await expect(
      api.getWorkspaceExportContent(workspaceId, { noteIds: [first] }, req)
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(notes.getWorkspaceByNote).not.toHaveBeenCalled();
    expect(documents.getWorkspaceExportContent).not.toHaveBeenCalled();
  });

  it.each(['missing', 'other workspace'])('rejects %s before fetching', async (reason) => {
    const { api, documents, notes } = apiSetup();
    if (reason === 'missing') notes.getWorkspaceByNote.mockRejectedValue(new NotFoundException());
    else notes.getWorkspaceByNote.mockResolvedValue({ id: second });
    await expect(
      api.getWorkspaceExportContent(workspaceId, { noteIds: [first] }, req)
    ).rejects.toThrow(`Note ${first} is unavailable`);
    expect(documents.getWorkspaceExportContent).not.toHaveBeenCalled();
  });

  it('validates length, UUIDs and case-insensitive duplicates', async () => {
    const { api, authorization } = apiSetup();
    for (const noteIds of [[], ['bad'], Array(17).fill(first), [first, first.toUpperCase()]]) {
      await expect(
        api.getWorkspaceExportContent(workspaceId, { noteIds }, req)
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(authorization.hasWorkspaceItemPermission).not.toHaveBeenCalled();
  });
});

describe('workspace export committed content', () => {
  it('selects latest revisions deterministically and returns request order with nulls', async () => {
    const query = {
      innerJoinAndSelect: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      distinctOn: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      getMany: vi
        .fn()
        .mockResolvedValue([{ document: { id: first }, content: [{ type: 'paragraph' }] }]),
    };
    const source = { getRepository: () => ({ createQueryBuilder: () => query }) };
    const storage = {
      getAttachmentBaseUrl: () => 'https://objects.example/bucket/document-attachments/',
    };
    const service = new DocumentService(
      {} as Repository<DocumentEntity>,
      storage as unknown as StorageService,
      source as unknown as DataSource,
      {} as AuthorizationService,
      {} as ClientKafka,
      {} as MySchema,
      { get: () => ({ serviceAccountUserId: 'svc' }) } as unknown as ConfigService
    );
    expect(await service.getWorkspaceExportContent([second, first])).toEqual({
      attachmentBaseUrl: 'https://objects.example/bucket/document-attachments/',
      notes: [
        { noteId: second, content: null },
        { noteId: first, content: [{ type: 'paragraph' }] },
      ],
    });
    expect(query.distinctOn).toHaveBeenCalledWith(['document.id']);
    expect(query.addOrderBy).toHaveBeenNthCalledWith(1, 'revision.createdAt', 'DESC');
    expect(query.addOrderBy).toHaveBeenNthCalledWith(2, 'revision.id', 'DESC');
  });
});
