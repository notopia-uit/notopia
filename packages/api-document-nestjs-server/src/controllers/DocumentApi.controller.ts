import { Body, Controller, DefaultValuePipe, Get, Post, Param, ParseIntPipe, ParseFloatPipe, Query, Req } from '@nestjs/common';
import { Observable } from 'rxjs';
import { Cookies, Headers } from '../decorators';
import { DocumentApi } from '../api';
import { CommittedRevision, GetDocumentAttachmentUploadUrl200Response, TemplateContent, WorkspaceExportContent, WorkspaceExportContentRequest,  } from '../models';

@Controller()
export class DocumentApiController {
  constructor(private readonly documentApi: DocumentApi) {}

  @Post('/document/documents/:documentId/commit')
  commitDocument(@Param('documentId') documentId: string, @Req() request: Request): CommittedRevision | Promise<CommittedRevision> | Observable<CommittedRevision> {
    return this.documentApi.commitDocument(documentId, request);
  }

  @Get('/document/documents/:documentId/attachment-url')
  getDocumentAttachmentUploadUrl(@Param('documentId') documentId: string, @Query('filename') filename: string, @Req() request: Request): GetDocumentAttachmentUploadUrl200Response | Promise<GetDocumentAttachmentUploadUrl200Response> | Observable<GetDocumentAttachmentUploadUrl200Response> {
    return this.documentApi.getDocumentAttachmentUploadUrl(documentId, filename, request);
  }

  @Get('/document/documents/:documentId/template-content')
  getTemplateContent(@Param('documentId') documentId: string, @Query('templateNoteId') templateNoteId: string, @Req() request: Request): TemplateContent | Promise<TemplateContent> | Observable<TemplateContent> {
    return this.documentApi.getTemplateContent(documentId, templateNoteId, request);
  }

  @Post('/document/workspaces/:workspaceId/export-content')
  getWorkspaceExportContent(@Param('workspaceId') workspaceId: string, @Body() workspaceExportContentRequest: WorkspaceExportContentRequest, @Req() request: Request): WorkspaceExportContent | Promise<WorkspaceExportContent> | Observable<WorkspaceExportContent> {
    return this.documentApi.getWorkspaceExportContent(workspaceId, workspaceExportContentRequest, request);
  }

} 