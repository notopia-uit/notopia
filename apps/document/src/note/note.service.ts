import { status } from '@grpc/grpc-js';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { type ClientGrpc } from '@nestjs/microservices';
import {
  NOTE_PACKAGE_NAME,
  NOTE_SERVICE_NAME,
  Note,
  NoteServiceClient,
  Trashed,
  TrashedBy,
  Workspace,
} from '@notopia-uit/pb/note';
import { firstValueFrom } from 'rxjs';

import { isGrpcError } from '#/common';

import { NoteModel, TrashedModel, WorkspaceModel } from './models';
import { NoteNotFoundException } from './note-not-found.exception';
import { WorkspaceNoteNotFoundException } from './workspace-note-not-found.exception';

@Injectable()
export class NoteService implements OnModuleInit {
  private readonly logger = new Logger(NoteService.name);
  private static readonly batchGetNoteWorkspacesLimit = 500;
  private noteServiceClient!: NoteServiceClient;

  constructor(@Inject(NOTE_PACKAGE_NAME) private readonly client: ClientGrpc) {}

  onModuleInit(): void {
    this.noteServiceClient = this.client.getService<NoteServiceClient>(NOTE_SERVICE_NAME);
  }

  async getNoteById({
    noteId,
    userId,
    excludeTrashed = false,
  }: {
    noteId: string;
    userId: string;
    excludeTrashed?: boolean;
  }): Promise<NoteModel> {
    this.logger.debug({ noteId, userId, excludeTrashed }, 'Fetching note by ID');
    let note: Note | undefined;
    try {
      const response = await firstValueFrom(
        this.noteServiceClient.getNote({
          id: noteId,
          userId: userId,
          excludeTrashed: excludeTrashed,
        })
      );
      note = response.note;
    } catch (error) {
      if (isGrpcError(error) && error.code === status.NOT_FOUND) {
        throw new NoteNotFoundException(noteId, error);
      }
      throw error;
    }
    if (!note) {
      throw new NoteNotFoundException(noteId);
    }

    if (!note.updatedAt) {
      throw new InternalServerErrorException(
        `Note with id ${noteId} is missing updatedAt timestamp`
      );
    }
    this.logger.debug({ noteId }, 'Fetched note by ID successfully');
    return {
      id: note.id,
      name: note.name,
      tags: note.tags,
      folderId: note.folderId,
      icon: note.icon,
      updatedAt: note.updatedAt,
      trashed: note.trashed ? this.toTrashedModel(note.trashed) : undefined,
    };
  }

  async checkTemplateInsertion(
    userId: string,
    destinationNoteId: string,
    templateNoteId: string
  ): Promise<void> {
    try {
      await firstValueFrom(
        this.noteServiceClient.checkTemplateInsertion({ userId, destinationNoteId, templateNoteId })
      );
    } catch (error) {
      if (isGrpcError(error)) {
        switch (error.code) {
          case status.INVALID_ARGUMENT:
            throw new BadRequestException('Invalid destination or template note ID.');
          case status.PERMISSION_DENIED:
            throw new ForbiddenException('You no longer have permission to insert templates here.');
          case status.NOT_FOUND:
            throw new NotFoundException('The template or destination note is no longer available.');
        }
      }
      throw error;
    }
  }

  // TODO: previously used to fetch each, but we might going to change batch, maybe this will be removed
  async getNoteName(noteId: string): Promise<string> {
    this.logger.debug({ noteId }, 'getNoteName');
    const response = await firstValueFrom(this.noteServiceClient.getNoteName({ id: noteId }));
    this.logger.debug({ noteId, name: response.name }, 'Fetched note name successfully');
    return response.name;
  }

  async getWorkspaceByNote({
    userId,
    noteId,
  }: {
    userId: string;
    noteId: string;
  }): Promise<WorkspaceModel> {
    this.logger.debug({ noteId, userId }, 'Fetching workspace by note ID');
    let workspace: Workspace | undefined;
    try {
      const response = await firstValueFrom(
        this.noteServiceClient.getWorkspaceByNote({
          noteId: noteId,
          userId: userId,
        })
      );
      workspace = response.workspace;
    } catch (error) {
      if (isGrpcError(error) && error.code === status.NOT_FOUND) {
        throw new WorkspaceNoteNotFoundException(noteId, error);
      }
      throw error;
    }
    if (!workspace) {
      throw new WorkspaceNoteNotFoundException(noteId);
    }
    this.logger.debug(
      { noteId, workspaceId: workspace.id },
      'Fetched workspace by note ID successfully'
    );
    return {
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
    };
  }

  // NOTE: Keys are the canonical lowercase UUIDs returned by the note service. Callers pass
  // our own IDs (already lowercase); normalize first if this ever takes user input.
  async batchGetNoteWorkspaces(noteIds: string[]): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    for (let i = 0; i < noteIds.length; i += NoteService.batchGetNoteWorkspacesLimit) {
      const response = await firstValueFrom(
        this.noteServiceClient.batchGetNoteWorkspaces({
          noteIds: noteIds.slice(i, i + NoteService.batchGetNoteWorkspacesLimit),
        })
      );
      for (const [noteId, workspaceId] of Object.entries(response.workspaceIds)) {
        result.set(noteId, workspaceId);
      }
    }
    return result;
  }

  toTrashedModel(trashed: Trashed): TrashedModel {
    switch (trashed.by) {
      case TrashedBy.TRASHED_BY_UNSPECIFIED:
        throw new InternalServerErrorException('Trashed by value is unspecified');
      case TrashedBy.TRASHED_BY_PURPOSE:
        if (!trashed.at) {
          throw new InternalServerErrorException(
            'Trashed at timestamp is required for TRASHED_BY_PURPOSE'
          );
        }
        return {
          by: 'purpose',
          at: trashed.at,
        };
      case TrashedBy.TRASHED_BY_PARENT:
        if (!trashed.at) {
          throw new InternalServerErrorException(
            'Trashed at timestamp is required for TRASHED_BY_PARENT'
          );
        }
        return {
          by: 'parent',
          at: trashed.at,
        };
      default:
        throw new InternalServerErrorException('Unknown trashed by value');
    }
  }
}
