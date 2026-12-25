package app

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/notopia-uit/notopia/internal/note/domain"
	"github.com/notopia-uit/notopia/internal/note/errs"
	commonhandler "github.com/notopia-uit/notopia/pkg/common/handler"
)

type ChangeNoteIcon struct {
	ID     uuid.UUID
	Icon   string
	UserID string
}

type ChangeNoteIconHandler struct {
	authorizationSvc AuthorizationSvc
	uow              domain.UnitOfWork
}

func NewChangeNoteIconHandler(
	authorizationSvc AuthorizationSvc,
	uow domain.UnitOfWork,
) *ChangeNoteIconHandler {
	return &ChangeNoteIconHandler{
		authorizationSvc: authorizationSvc,
		uow:              uow,
	}
}

var ProvideChangeNoteIconHandler = NewChangeNoteIconHandler

type ChangeNoteIconCmd commonhandler.Cmd[ChangeNoteIcon]

var _ ChangeNoteIconCmd = (*ChangeNoteIconHandler)(nil)

func (h *ChangeNoteIconHandler) Handle(ctx context.Context, cmd *ChangeNoteIcon) error {
	return h.uow.Execute(ctx, func(r domain.RepoRegistry) error {
		noteRepo := r.Note()

		workspaceID, err := noteRepo.GetWorkspaceIDByID(ctx, cmd.ID)
		if err != nil {
			return err
		}
		hasPermission, err := h.authorizationSvc.HasWorkspaceItemPermission(ctx, cmd.UserID, workspaceID, WorkspaceItemPermissionWrite)
		if err != nil {
			return err
		}
		if !hasPermission {
			return errs.NewForbidden(
				fmt.Sprintf("user %s does not have permission to change icon of note %s", cmd.UserID, cmd.ID),
			)
		}
		note, err := noteRepo.GetByID(ctx, cmd.ID, true)
		if err != nil {
			return err
		}
		note.SetIcon(cmd.Icon, cmd.UserID)
		return noteRepo.Save(ctx, note)
	})
}
