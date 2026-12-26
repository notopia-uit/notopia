import { status } from '@grpc/grpc-js';
import {
  BadRequestException,
  ForbiddenException,
  HttpStatus,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { DocumentApi as DocumentApiDefinition } from '@notopia-uit/api-document-nestjs-server/api';
import {
  CommittedRevision,
  TemplateContent,
  WorkspaceExportContentRequest,
} from '@notopia-uit/api-document-nestjs-server/models';
import type { Request as ExpressRequest } from 'express';
import { Traceable } from 'nestjs-otel';

import { isGrpcError, User } from '#/common';

import { AuthorizationService } from '../authorization/authorization.service';
import { HocuspocusService } from '../hocuspocus';
import { NoteService } from '../note';
import { DocumentPermissionException } from './document-permission.exception';
import { DocumentService } from './document.service';

@Traceable()
export class DocumentApi extends DocumentApiDefinition {
  private readonly logger = new Logger(DocumentApi.name);

  constructor(
    private readonly documentService: DocumentService,
    private readonly hocuspocusService: HocuspocusService,
    private readonly authorizationService: AuthorizationService,
    private readonly noteService: NoteService
  ) {
    super();
  }

  override async getWorkspaceExportContent(
    workspaceId: string,
    body: WorkspaceExportContentRequest,
    req: Request
  ) {
    const user = (req as unknown as Record<string, unknown>).user as User | undefined;
    if (!user) {
      throw new UnauthorizedException('User not authenticated');
    }
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (
      !uuidPattern.test(workspaceId) ||
      !body ||
      !Array.isArray(body.noteIds) ||
      body.noteIds.length < 1 ||
      body.noteIds.length > 16 ||
      body.noteIds.some((id) => typeof id !== 'string' || !uuidPattern.test(id)) ||
      new Set(body.noteIds.map((id) => id.toLowerCase())).size !== body.noteIds.length
    ) {
      throw new BadRequestException('Expected a workspace UUID and 1 to 16 unique note UUIDs');
    }
    const canRead = await this.authorizationService.hasWorkspaceItemPermission({
      memberId: user.id,
      workspaceId,
      permission: 'read',
    });
    if (!canRead) {
      throw new ForbiddenException('Workspace item read permission required');
    }
    for (const noteId of body.noteIds) {
      let noteWorkspace;
      try {
        noteWorkspace = await this.noteService.getWorkspaceByNote({ noteId, userId: user.id });
      } catch (error) {
        if (
          error instanceof NotFoundException ||
          (isGrpcError(error) && error.code === status.PERMISSION_DENIED)
        ) {
          throw new NotFoundException(`Note ${noteId} is unavailable`);
        }
        throw error;
      }
      if (noteWorkspace.id.toLowerCase() !== workspaceId.toLowerCase()) {
        throw new NotFoundException(`Note ${noteId} is unavailable`);
      }
    }
    const res = (req as unknown as ExpressRequest).res;
    res?.setHeader('Cache-Control', 'no-store');
    res?.status(HttpStatus.OK);
    return this.documentService.getWorkspaceExportContent(body.noteIds);
  }

  override async getTemplateContent(
    documentId: string,
    templateNoteId: string,
    req: Request
  ): Promise<TemplateContent> {
    const user = (req as unknown as Record<string, unknown>).user as User | undefined;
    if (!user) {
      throw new UnauthorizedException('User not authenticated');
    }
    await this.noteService.checkTemplateInsertion(user.id, documentId, templateNoteId ?? '');
    const content = await this.documentService.getLatestCommittedContent(templateNoteId);
    (req as unknown as ExpressRequest).res?.setHeader('Cache-Control', 'no-store');
    return { content };
  }

  override async commitDocument(documentId: string, req: Request): Promise<CommittedRevision> {
    this.logger.log({ documentId }, 'commitDocument: received');
    const user = (req as unknown as Record<string, unknown>).user as User | undefined;
    if (!user) {
      throw new UnauthorizedException('User not authenticated');
    }
    const res = (req as unknown as ExpressRequest).res;
    if (!res) {
      throw new Error('commitDocument: express response not available on the request');
    }
    try {
      const canWrite = await this.authorizationService.hasNotePermission({
        documentId,
        memberId: user.id,
        permission: 'write',
      });
      if (!canWrite) {
        throw new DocumentPermissionException(documentId, user.id);
      }
      // commitIfDue reads the stored row; edits still in the store debounce would be missed
      await this.hocuspocusService.flushStore(documentId);
      const { revisionId, modifiedCleared, committedContentHash } =
        await this.documentService.commitIfDue({
          documentId,
          trigger: 'manual',
          authorId: user.id,
          force: true,
          minIntervalSeconds: 0,
        });
      if (modifiedCleared && committedContentHash) {
        this.hocuspocusService.clearModifiedIfCommitted(documentId, committedContentHash);
      }
      // The generated controller has no per-response status, but Nest sets the route's default
      // status (201 for POST) before calling the handler and does not set it again when
      // replying, so the status set on `res` wins:
      // - 201 {id}: a new revision was created
      // - 200 {id}: nothing changed (not modified, or same content as the latest revision);
      //   id is the latest revision
      // - 204: nothing changed and the document has no revision yet
      if (revisionId) {
        res.status(HttpStatus.CREATED);
        this.logger.log({ documentId, revisionId }, 'commitDocument: committed');
        return { id: revisionId };
      }
      const latestRevisionId = await this.documentService.getLatestRevisionId(documentId);
      if (!latestRevisionId) {
        res.status(HttpStatus.NO_CONTENT);
        this.logger.log({ documentId }, 'commitDocument: nothing to commit, no revision');
        // 204 has no body; the generated signature has no void variant
        return undefined as unknown as CommittedRevision;
      }
      res.status(HttpStatus.OK);
      const response: CommittedRevision = { id: latestRevisionId };
      this.logger.log({ documentId }, 'commitDocument: nothing to commit');
      this.logger.debug({ response }, 'commitDocument: response');
      return response;
    } catch (error) {
      this.logger.error({ err: error, documentId }, 'commitDocument: error');
      throw error;
    }
  }

  override async getDocumentAttachmentUploadUrl(
    documentId: string,
    filename: string,
    req: Request
  ) {
    this.logger.log({ documentId, filename }, 'getDocumentAttachmentUploadUrl: received');
    const user = (req as unknown as Record<string, unknown>).user as User | undefined;
    if (!user) {
      throw new UnauthorizedException('User not authenticated');
    }
    try {
      const result = await this.documentService.getAttachmentUploadUrl({
        documentId,
        filename,
        userId: user.id,
      });
      this.logger.log({ documentId, filename }, 'getDocumentAttachmentUploadUrl: done');
      this.logger.debug(
        { uploadUrl: result.uploadUrl },
        'getDocumentAttachmentUploadUrl: response'
      );
      return result;
    } catch (error) {
      this.logger.error(
        { err: error, documentId, filename },
        'getDocumentAttachmentUploadUrl: error'
      );
      throw error;
    }
  }
}
