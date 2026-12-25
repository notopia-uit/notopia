package app

import (
	"context"
	"strings"

	"github.com/google/uuid"
	"github.com/notopia-uit/notopia/internal/note/errs"
	commonhandler "github.com/notopia-uit/notopia/pkg/common/handler"
)

type GetWorkspaceTemplates struct {
	WorkspaceID   uuid.UUID
	UserID        string
	IncludeNotes  bool
	Search        string
	ExcludeNoteID *uuid.UUID
}

type WorkspaceTemplate struct {
	ID   uuid.UUID
	Name string
}

type WorkspaceTemplates struct {
	FolderID *uuid.UUID
	Path     []string
	Active   bool
	Notes    []WorkspaceTemplate
}

func (t WorkspaceTemplates) FolderPath() *string {
	if len(t.Path) == 0 {
		return nil
	}
	escapes := strings.NewReplacer(`\`, `\\`, `/`, `\/`)
	var path strings.Builder
	for _, segment := range t.Path {
		path.WriteString(escapes.Replace(segment))
		path.WriteByte('/')
	}
	return new(path.String())
}

type GetWorkspaceTemplatesQuery commonhandler.Query[GetWorkspaceTemplates, WorkspaceTemplates]

type GetWorkspaceTemplatesHandler struct {
	auth      AuthorizationSvc
	readModel WorkspaceTemplatesReadModel
}

var _ GetWorkspaceTemplatesQuery = (*GetWorkspaceTemplatesHandler)(nil)

func NewGetWorkspaceTemplatesHandler(auth AuthorizationSvc, readModel WorkspaceTemplatesReadModel) *GetWorkspaceTemplatesHandler {
	return &GetWorkspaceTemplatesHandler{auth: auth, readModel: readModel}
}

var ProvideGetWorkspaceTemplatesHandler = NewGetWorkspaceTemplatesHandler

func (h *GetWorkspaceTemplatesHandler) Handle(ctx context.Context, query *GetWorkspaceTemplates) (WorkspaceTemplates, error) {
	if err := requireTemplatePermission(ctx, h.auth, query.UserID, query.WorkspaceID); err != nil {
		return WorkspaceTemplates{}, err
	}
	return h.readModel.ReadWorkspaceTemplates(ctx, query)
}

func requireTemplatePermission(ctx context.Context, auth AuthorizationSvc, userID string, workspaceID uuid.UUID) error {
	allowed, err := auth.HasWorkspaceItemPermission(ctx, userID, workspaceID, WorkspaceItemPermissionWrite)
	if err != nil {
		return err
	}
	if !allowed {
		return errs.NewForbidden("You need workspace write access to manage or insert templates.")
	}
	return nil
}
