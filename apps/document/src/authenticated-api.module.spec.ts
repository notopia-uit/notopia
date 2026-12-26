import { TerminusModule } from '@nestjs/terminus';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { expect, it, vi } from 'vitest';

import { authenticatedApiModule } from './authenticated-api.module';
import { SCALING_CONFIG } from './config';
import { DocumentApi } from './document/document.api';
import { HEALTH_REDIS, HealthController } from './health/health.controller';

it('protects every generated API route while health remains public', async () => {
  const attachment = vi.fn((_id: string, _filename: string, request: { user: { id: string } }) => ({
    userId: request.user.id,
  }));
  const workspaceId = '01800000-0000-7000-8000-000000000001';
  const noteId = '01800000-0000-7000-8000-000000000002';
  const exportContent = {
    attachmentBaseUrl: 'https://objects.example.test/bucket/document-attachments/',
    notes: [{ noteId, content: null }],
  };
  const exportApi = new DocumentApi(
    { getWorkspaceExportContent: () => Promise.resolve(exportContent) } as never,
    {} as never,
    { hasWorkspaceItemPermission: () => Promise.resolve(true) } as never,
    { getWorkspaceByNote: () => Promise.resolve({ id: workspaceId }) } as never
  );
  class DocumentImplementation {
    commitDocument() {
      return {};
    }
    getDocumentAttachmentUploadUrl = attachment;
    getWorkspaceExportContent = exportApi.getWorkspaceExportContent.bind(exportApi);
  }
  class RevisionImplementation {
    deleteRevision() {}
    getRevisionWithContent() {
      return {};
    }
    getRevisions() {
      return {};
    }
    renameRevision() {}
  }
  const module = await Test.createTestingModule({
    imports: [
      authenticatedApiModule({
        apiImplementations: {
          documentApi: DocumentImplementation as never,
          revisionApi: RevisionImplementation as never,
        },
      }),
      TerminusModule,
    ],
    controllers: [HealthController],
    providers: [
      {
        provide: DataSource,
        useValue: {
          query: () => Promise.resolve([]),
          showMigrations: () => Promise.resolve(false),
        },
      },
      { provide: SCALING_CONFIG, useValue: { enabled: false } },
      { provide: HEALTH_REDIS, useValue: { ping: () => Promise.resolve('PONG') } },
    ],
  }).compile();
  const app = module.createNestApplication();
  await app.listen(0, '127.0.0.1');
  try {
    const url = await app.getUrl();
    const routes = [
      ['POST', '/document/documents/one/commit', 201],
      ['GET', '/document/documents/one/attachment-url?filename=a', 200],
      ['DELETE', '/document/revisions/one', 200],
      ['GET', '/document/revisions/one', 200],
      ['GET', '/document/revisions?documentId=one', 200],
      ['POST', '/document/revisions/one/rename', 201],
    ];
    for (const [method, path, expected] of routes as [string, string, number][]) {
      expect((await fetch(url + path, { method })).status, path).toBe(401);
      expect(
        (await fetch(url + path, { method, headers: { 'x-forwarded-id': 'user-1' } })).status,
        path
      ).toBe(expected);
    }
    const response = await fetch(`${url}/document/documents/one/attachment-url?filename=a`, {
      headers: { 'x-forwarded-id': 'user-1' },
    });
    expect(await response.json()).toEqual({ userId: 'user-1' });
    const exportUrl = `${url}/document/workspaces/${workspaceId}/export-content`;
    expect((await fetch(exportUrl, { method: 'POST' })).status).toBe(401);
    const exported = await fetch(exportUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-id': 'user-1' },
      body: JSON.stringify({ noteIds: [noteId] }),
    });
    expect(exported.status).toBe(200);
    expect(exported.headers.get('cache-control')).toBe('no-store');
    expect(await exported.json()).toEqual(exportContent);
    expect((await fetch(`${url}/document/health/live`)).status).toBe(200);
    expect((await fetch(`${url}/document/health/ready`)).status).toBe(200);
    expect((await fetch(`${url}/document/health/startup`)).status).toBe(200);
  } finally {
    await app.close();
  }
});
