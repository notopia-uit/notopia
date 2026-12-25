package http

import (
	"context"

	"github.com/notopia-uit/notopia/internal/note/app"
	"github.com/notopia-uit/notopia/internal/note/errs"
	"github.com/notopia-uit/notopia/pkg/api/note"
	commonhttp "github.com/notopia-uit/notopia/pkg/common/http"
)

func (h *StrictHandler) GetWorkspaceTemplateFolder(
	ctx context.Context, request note.GetWorkspaceTemplateFolderRequestObject,
) (note.GetWorkspaceTemplateFolderResponseObject, error) {
	user, ok := commonhttp.UserFromContext(ctx)
	if !ok {
		return nil, errs.Unauthorized
	}
	result, err := h.App.Queries.GetWorkspaceTemplates.Handle(ctx, &app.GetWorkspaceTemplates{
		WorkspaceID:   request.WorkspaceId,
		UserID:        user.ID,
		IncludeNotes:  false,
		Search:        "",
		ExcludeNoteID: nil,
	})
	if err != nil {
		return nil, err
	}
	return note.GetWorkspaceTemplateFolder200JSONResponse{
		FolderId: result.FolderID,
		Path:     result.FolderPath(),
		Active:   result.Active,
	}, nil
}

func (h *StrictHandler) SetWorkspaceTemplateFolder(
	ctx context.Context, request note.SetWorkspaceTemplateFolderRequestObject,
) (note.SetWorkspaceTemplateFolderResponseObject, error) {
	user, ok := commonhttp.UserFromContext(ctx)
	if !ok {
		return nil, errs.Unauthorized
	}
	err := h.App.Cmds.SetTemplateFolder.Handle(ctx, &app.SetTemplateFolder{
		WorkspaceID: request.WorkspaceId,
		UserID:      user.ID,
		Path:        &request.Body.Path,
	})
	if err != nil {
		return nil, err
	}
	return note.SetWorkspaceTemplateFolder204Response{}, nil
}

func (h *StrictHandler) ClearWorkspaceTemplateFolder(
	ctx context.Context, request note.ClearWorkspaceTemplateFolderRequestObject,
) (note.ClearWorkspaceTemplateFolderResponseObject, error) {
	user, ok := commonhttp.UserFromContext(ctx)
	if !ok {
		return nil, errs.Unauthorized
	}
	err := h.App.Cmds.SetTemplateFolder.Handle(ctx, &app.SetTemplateFolder{
		WorkspaceID: request.WorkspaceId,
		UserID:      user.ID,
		Path:        nil,
	})
	if err != nil {
		return nil, err
	}
	return note.ClearWorkspaceTemplateFolder204Response{}, nil
}

func (h *StrictHandler) ListWorkspaceTemplates(
	ctx context.Context, request note.ListWorkspaceTemplatesRequestObject,
) (note.ListWorkspaceTemplatesResponseObject, error) {
	user, ok := commonhttp.UserFromContext(ctx)
	if !ok {
		return nil, errs.Unauthorized
	}
	query := app.GetWorkspaceTemplates{
		WorkspaceID:   request.WorkspaceId,
		UserID:        user.ID,
		IncludeNotes:  true,
		Search:        "",
		ExcludeNoteID: request.Params.ExcludeNoteId,
	}
	if request.Params.Query != nil {
		query.Search = *request.Params.Query
	}
	result, err := h.App.Queries.GetWorkspaceTemplates.Handle(ctx, &query)
	if err != nil {
		return nil, err
	}
	templates := make([]note.WorkspaceTemplate, len(result.Notes))
	for i, template := range result.Notes {
		templates[i] = note.WorkspaceTemplate{Id: template.ID, Name: template.Name}
	}
	return note.ListWorkspaceTemplates200JSONResponse{
		Active:    result.Active,
		Templates: templates,
	}, nil
}
