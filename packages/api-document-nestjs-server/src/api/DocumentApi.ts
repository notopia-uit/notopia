import { Injectable } from '@nestjs/common';
import { Observable } from 'rxjs';
import { CommittedRevision, GetDocumentAttachmentUploadUrl200Response, TemplateContent,  } from '../models';


@Injectable()
export abstract class DocumentApi {

  abstract commitDocument(documentId: string,  request: Request): CommittedRevision | Promise<CommittedRevision> | Observable<CommittedRevision>;


  abstract getDocumentAttachmentUploadUrl(documentId: string, filename: string,  request: Request): GetDocumentAttachmentUploadUrl200Response | Promise<GetDocumentAttachmentUploadUrl200Response> | Observable<GetDocumentAttachmentUploadUrl200Response>;


  abstract getTemplateContent(documentId: string, templateNoteId: string,  request: Request): TemplateContent | Promise<TemplateContent> | Observable<TemplateContent>;

} 