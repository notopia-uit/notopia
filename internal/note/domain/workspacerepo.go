package domain

import (
	"context"

	"github.com/google/uuid"
)

type WorkspaceRepo interface {
	GetBySlug(ctx context.Context, slug string, forUpdate bool) (*Workspace, error)
	GetByID(ctx context.Context, id uuid.UUID, forUpdate bool) (*Workspace, error)
	GetIDBySlug(ctx context.Context, slug string) (*uuid.UUID, error)
	CheckSlugExists(ctx context.Context, slug string) (bool, error)
	Save(ctx context.Context, workspace *Workspace) error
	ResolveTemplateFolderPath(ctx context.Context, workspaceID uuid.UUID, path []string) ([]uuid.UUID, error)
	SetTemplateFolder(ctx context.Context, workspaceID, folderID uuid.UUID) error
	ClearTemplateFolder(ctx context.Context, workspaceID uuid.UUID) error
}
