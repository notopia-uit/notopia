package app

import (
	"context"
	"time"

	"github.com/google/uuid"
)

type CheckWorkspaceSlugExistsReadModel interface {
	Handle(ctx context.Context, slug string) (bool, error)
}

type GetNoteReadModelParams struct {
	ID             uuid.UUID
	ExcludeTrashed bool
}

type GetNoteReadModel interface {
	Handle(ctx context.Context, p *GetNoteReadModelParams) (*Note, error)
}

type GetFolderReadModelParams struct {
	ID             uuid.UUID
	ExcludeTrashed bool
}

type GetFolderReadModel interface {
	Handle(ctx context.Context, p *GetFolderReadModelParams) (Folder, error)
}

type GetWorkspacesReadModel interface {
	Handle(ctx context.Context, ids []uuid.UUID) ([]Workspace, error)
}

type GetNoteGraphReadModelParams struct {
	ID    uuid.UUID
	Depth int
}

type GetNoteGraphReadModel interface {
	Handle(ctx context.Context, p *GetNoteGraphReadModelParams) (Graph, error)
}

type GetNoteLinksReadModelParams struct {
	ID            uuid.UUID
	OutgoingLinks bool
	Backlinks     bool
}

type GetNoteLinksReadModel interface {
	Handle(ctx context.Context, p *GetNoteLinksReadModelParams) (NoteLinkResult, error)
}

type GetWorkspaceByNoteReadModel interface {
	Handle(ctx context.Context, noteID uuid.UUID) (Workspace, error)
}

type WorkspaceBySlugReadModel interface {
	Handle(ctx context.Context, slug string) (Workspace, error)
}

type GetWorkspaceGraphReadModelParams struct {
	ID            uuid.UUID
	IgnoreOrphans bool
}

type GetWorkspaceGraphReadModel interface {
	Handle(ctx context.Context, p *GetWorkspaceGraphReadModelParams) (Graph, error)
}

type GetWorkspaceTreeReadModelParams struct {
	WorkspaceID    uuid.UUID
	RootFolderID   uuid.UUID
	IncludeTrashed bool
	Depth          uint
	Sort           GetWorkspaceTreeSort
}

type GetWorkspaceTreeReadModel interface {
	Handle(ctx context.Context, p *GetWorkspaceTreeReadModelParams) (WorkspaceTreeFolder, error)
}

type GetNotesWorkspaceIDsReadModel interface {
	Handle(ctx context.Context, noteIDs []uuid.UUID) (map[uuid.UUID]uuid.UUID, error)
}

type TrashWorkspacesReadModel interface {
	Handle(ctx context.Context, before time.Time) ([]uuid.UUID, error)
}

type WorkspaceTemplatesReadModel interface {
	ReadWorkspaceTemplates(ctx context.Context, query *GetWorkspaceTemplates) (WorkspaceTemplates, error)
	ReadTemplateInsertion(ctx context.Context, destinationNoteID, templateNoteID uuid.UUID) (workspaceID uuid.UUID, eligible bool, err error)
}
