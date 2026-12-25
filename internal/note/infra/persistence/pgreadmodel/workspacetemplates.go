package pgreadmodel

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/notopia-uit/notopia/internal/note/app"
	"github.com/notopia-uit/notopia/internal/note/errs"
	"github.com/notopia-uit/notopia/internal/note/infra/persistence/pgsqlc"
)

type WorkspaceTemplates struct {
	queries *pgsqlc.Queries
}

var _ app.WorkspaceTemplatesReadModel = (*WorkspaceTemplates)(nil)

func NewWorkspaceTemplates(queries *pgsqlc.Queries) *WorkspaceTemplates {
	return &WorkspaceTemplates{queries: queries}
}

var ProvideWorkspaceTemplates = NewWorkspaceTemplates

func (m *WorkspaceTemplates) ReadWorkspaceTemplates(ctx context.Context, query *app.GetWorkspaceTemplates) (app.WorkspaceTemplates, error) {
	rows, err := m.queries.ReadWorkspaceTemplates(ctx, &pgsqlc.ReadWorkspaceTemplatesParams{
		WorkspaceID:   query.WorkspaceID,
		IncludeNotes:  query.IncludeNotes,
		Search:        query.Search,
		ExcludeNoteID: query.ExcludeNoteID,
	})
	if err != nil {
		return app.WorkspaceTemplates{}, toErr(err)
	}
	if len(rows) == 0 {
		return app.WorkspaceTemplates{}, errs.NewWorkspaceNotFound(query.WorkspaceID, nil)
	}
	result := app.WorkspaceTemplates{
		FolderID: rows[0].FolderID,
		Path:     rows[0].Path,
		Active:   rows[0].Active,
		Notes:    nil,
	}
	for _, row := range rows {
		if row.NoteID != nil && row.NoteName != nil {
			result.Notes = append(result.Notes, app.WorkspaceTemplate{ID: *row.NoteID, Name: *row.NoteName})
		}
	}
	return result, nil
}

func (m *WorkspaceTemplates) ReadTemplateInsertion(ctx context.Context, destinationNoteID, templateNoteID uuid.UUID) (uuid.UUID, bool, error) {
	result, err := m.queries.ReadTemplateInsertion(ctx, &pgsqlc.ReadTemplateInsertionParams{
		DestinationNoteID: destinationNoteID,
		TemplateNoteID:    templateNoteID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, false, errs.NewNoteNotFound(destinationNoteID, err)
	}
	if err != nil {
		return uuid.Nil, false, toErr(err)
	}
	return result.WorkspaceID, result.Eligible, nil
}
