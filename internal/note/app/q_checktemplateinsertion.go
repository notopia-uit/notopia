package app

import (
	"context"

	"github.com/google/uuid"
	"github.com/notopia-uit/notopia/internal/note/errs"
	commonhandler "github.com/notopia-uit/notopia/pkg/common/handler"
)

type CheckTemplateInsertion struct {
	UserID            string
	DestinationNoteID uuid.UUID
	TemplateNoteID    uuid.UUID
}

type CheckTemplateInsertionQuery commonhandler.Query[CheckTemplateInsertion, struct{}]

type CheckTemplateInsertionHandler struct {
	auth      AuthorizationSvc
	readModel WorkspaceTemplatesReadModel
}

var _ CheckTemplateInsertionQuery = (*CheckTemplateInsertionHandler)(nil)

func NewCheckTemplateInsertionHandler(auth AuthorizationSvc, readModel WorkspaceTemplatesReadModel) *CheckTemplateInsertionHandler {
	return &CheckTemplateInsertionHandler{auth: auth, readModel: readModel}
}

var ProvideCheckTemplateInsertionHandler = NewCheckTemplateInsertionHandler

func (h *CheckTemplateInsertionHandler) Handle(ctx context.Context, query *CheckTemplateInsertion) (struct{}, error) {
	workspaceID, eligible, err := h.readModel.ReadTemplateInsertion(ctx, query.DestinationNoteID, query.TemplateNoteID)
	if err != nil {
		return struct{}{}, err
	}
	if err := requireTemplatePermission(ctx, h.auth, query.UserID, workspaceID); err != nil {
		return struct{}{}, err
	}
	if !eligible {
		return struct{}{}, errs.NewNoteNotFound(query.TemplateNoteID, nil)
	}
	return struct{}{}, nil
}
