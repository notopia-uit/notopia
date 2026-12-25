package app

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/notopia-uit/notopia/internal/note/domain"
	"github.com/notopia-uit/notopia/internal/note/errs"
	commonhandler "github.com/notopia-uit/notopia/pkg/common/handler"
)

type ChangeFolderIcon struct {
	ID     uuid.UUID
	Icon   string
	UserID string
}

type ChangeFolderIconHandler struct {
	authorizationSvc AuthorizationSvc
	uow              domain.UnitOfWork
}

func NewChangeFolderIconHandler(
	authorizationSvc AuthorizationSvc,
	uow domain.UnitOfWork,
) *ChangeFolderIconHandler {
	return &ChangeFolderIconHandler{
		authorizationSvc: authorizationSvc,
		uow:              uow,
	}
}

var ProvideChangeFolderIconHandler = NewChangeFolderIconHandler

type ChangeFolderIconCmd commonhandler.Cmd[ChangeFolderIcon]

var _ ChangeFolderIconCmd = (*ChangeFolderIconHandler)(nil)

func (h *ChangeFolderIconHandler) Handle(ctx context.Context, cmd *ChangeFolderIcon) error {
	return h.uow.Execute(ctx, func(r domain.RepoRegistry) error {
		folderRepo := r.Folder()

		workspaceID, err := folderRepo.GetWorkspaceIDByID(ctx, cmd.ID)
		if err != nil {
			return err
		}
		hasPermission, err := h.authorizationSvc.HasWorkspaceItemPermission(ctx, cmd.UserID, workspaceID, WorkspaceItemPermissionWrite)
		if err != nil {
			return err
		}
		if !hasPermission {
			return errs.NewForbidden(
				fmt.Sprintf("user %s does not have permission to change icon of folder %s", cmd.UserID, cmd.ID),
			)
		}
		folder, err := folderRepo.GetByID(ctx, cmd.ID, true)
		if err != nil {
			return err
		}
		folder.SetIcon(cmd.Icon, cmd.UserID)
		return folderRepo.Save(ctx, folder)
	})
}
