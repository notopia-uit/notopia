package pgrepo

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/notopia-uit/notopia/internal/note/domain"
	"github.com/notopia-uit/notopia/internal/note/errs"
	"github.com/notopia-uit/notopia/internal/note/infra/persistence/pgsqlc"
)

type Workspace struct {
	pgxPool       *pgxpool.Pool
	queries       *pgsqlc.Queries
	publisher     Publisher
	runInTx       *RunInTx
	inTransaction bool
}

var _ domain.WorkspaceRepo = (*Workspace)(nil)

func NewWorkspace(
	pgxPool *pgxpool.Pool,
	queries *pgsqlc.Queries,
	publisher Publisher,
	runInTx *RunInTx,
	inTransaction bool,
) *Workspace {
	return &Workspace{
		pgxPool:       pgxPool,
		queries:       queries,
		publisher:     publisher,
		runInTx:       runInTx,
		inTransaction: inTransaction,
	}
}

func NewNoTransactionWorkspace(
	pgxPool *pgxpool.Pool,
	queries *pgsqlc.Queries,
	runInTx *RunInTx,
) *Workspace {
	return NewWorkspace(pgxPool, queries, nil, runInTx, false)
}

var ProvideWorkspace = NewNoTransactionWorkspace

func (w *Workspace) GetBySlug(ctx context.Context, slug string, forUpdate bool) (*domain.Workspace, error) {
	workspace, err := w.queries.GetWorkspaceBySlug(ctx, pgsqlc.GetWorkspaceBySlugParams{
		Slug:      slug,
		ForUpdate: forUpdate,
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, errs.NewWorkspaceBySlugNotFound(slug, err)
		}
		return nil, toErr(err)
	}

	return workspaceToDomain(workspace), nil
}

func (w *Workspace) GetByID(ctx context.Context, id uuid.UUID, forUpdate bool) (*domain.Workspace, error) {
	workspace, err := w.queries.GetWorkspaceByID(ctx, pgsqlc.GetWorkspaceByIDParams{
		ID:        id,
		ForUpdate: forUpdate,
	},
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, errs.NewWorkspaceNotFound(id, err)
		}
		return nil, toErr(err)
	}

	return workspaceToDomain(workspace), nil
}

func (w *Workspace) GetIDBySlug(ctx context.Context, slug string) (*uuid.UUID, error) {
	result, err := w.queries.GetWorkspaceIDBySlug(ctx, slug)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, errs.NewWorkspaceBySlugNotFound(slug, err)
		}
		return nil, toErr(err)
	}
	return &result, nil
}

func (w *Workspace) CheckSlugExists(ctx context.Context, slug string) (bool, error) {
	result, err := w.queries.CheckSlugExists(ctx, slug)
	if err != nil {
		return false, toErr(err)
	}
	return result, nil
}

func (w *Workspace) ResolveTemplateFolderPath(ctx context.Context, workspaceID uuid.UUID, path []string) ([]uuid.UUID, error) {
	folders, err := w.queries.ResolveTemplateFolderPath(ctx, &pgsqlc.ResolveTemplateFolderPathParams{
		WorkspaceID: workspaceID,
		Path:        path,
	})
	if err != nil {
		return nil, toErr(err)
	}
	return folders, nil
}

func (w *Workspace) SetTemplateFolder(ctx context.Context, workspaceID, folderID uuid.UUID) error {
	if err := w.queries.SetTemplateFolder(ctx, &pgsqlc.SetTemplateFolderParams{
		WorkspaceID: workspaceID,
		FolderID:    folderID,
	}); err != nil {
		return toErr(err)
	}
	return nil
}

func (w *Workspace) ClearTemplateFolder(ctx context.Context, workspaceID uuid.UUID) error {
	if err := w.queries.ClearTemplateFolder(ctx, workspaceID); err != nil {
		return toErr(err)
	}
	return nil
}

func (w *Workspace) Save(ctx context.Context, workspace *domain.Workspace) (cerr error) {
	return w.runInTx.Execute(ctx, &runInTxParams{
		pgxPool:       w.pgxPool,
		queries:       w.queries,
		publisher:     w.publisher,
		inTransaction: w.inTransaction,
	}, func(params *RunInTxFnParams) error {
		err := params.queries.SaveWorkspace(ctx, &pgsqlc.SaveWorkspaceParams{
			ID:        workspace.ID(),
			Slug:      workspace.Slug(),
			Name:      workspace.Name(),
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
			DeletedAt: workspace.DeletedAt(),
		})
		if err != nil {
			return toErr(err)
		}
		for _, event := range workspace.PopEvents() {
			if err := params.publisher.Publish(ctx, event); err != nil {
				return errs.NewPersistenceInternal("failed to publish events", err)
			}
		}
		return nil
	})
}

func workspaceToDomain(workspace *pgsqlc.Workspace) *domain.Workspace {
	return domain.UnmarshalWorkspace(
		workspace.ID,
		workspace.Name,
		workspace.Slug,
		workspace.DeletedAt,
	)
}
