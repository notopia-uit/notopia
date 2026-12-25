package app

import (
	"context"
	"strings"

	"github.com/google/uuid"
	"github.com/notopia-uit/notopia/internal/note/domain"
	"github.com/notopia-uit/notopia/internal/note/errs"
	commonhandler "github.com/notopia-uit/notopia/pkg/common/handler"
)

type SetTemplateFolder struct {
	WorkspaceID uuid.UUID
	UserID      string
	Path        *string
}

type SetTemplateFolderCmd commonhandler.Cmd[SetTemplateFolder]

type SetTemplateFolderHandler struct {
	auth AuthorizationSvc
	uow  domain.UnitOfWork
}

var _ SetTemplateFolderCmd = (*SetTemplateFolderHandler)(nil)

func NewSetTemplateFolderHandler(auth AuthorizationSvc, uow domain.UnitOfWork) *SetTemplateFolderHandler {
	return &SetTemplateFolderHandler{auth: auth, uow: uow}
}

var ProvideSetTemplateFolderHandler = NewSetTemplateFolderHandler

func (h *SetTemplateFolderHandler) Handle(ctx context.Context, cmd *SetTemplateFolder) error {
	if err := requireTemplatePermission(ctx, h.auth, cmd.UserID, cmd.WorkspaceID); err != nil {
		return err
	}
	var path []string
	if cmd.Path != nil {
		var err error
		path, err = parseTemplateFolderPath(*cmd.Path)
		if err != nil {
			return err
		}
	}
	return h.uow.Execute(ctx, func(r domain.RepoRegistry) error {
		repo := r.Workspace()
		if _, err := repo.GetByID(ctx, cmd.WorkspaceID, true); err != nil {
			return err
		}
		if cmd.Path == nil {
			return repo.ClearTemplateFolder(ctx, cmd.WorkspaceID)
		}
		matches, err := repo.ResolveTemplateFolderPath(ctx, cmd.WorkspaceID, path)
		if err != nil {
			return err
		}
		switch len(matches) {
		case 0:
			return errs.NewInvalid("Folder not found. Enter the path to an active folder.")
		case 1:
			return repo.SetTemplateFolder(ctx, cmd.WorkspaceID, matches[0])
		default:
			return errs.NewInvalid("Multiple folders match this path. Rename one and try again.")
		}
	})
}

func parseTemplateFolderPath(path string) ([]string, error) {
	invalidPath := errs.NewInvalid(`Enter a workspace-relative folder path, for example Templates/. Escape a slash with \/ and a backslash with \\.`)
	var segments []string
	var segment strings.Builder
	escaped := false
	for _, char := range path {
		if escaped {
			if char != '/' && char != '\\' {
				return nil, invalidPath
			}
			segment.WriteRune(char)
			escaped = false
			continue
		}
		switch char {
		case '\\':
			escaped = true
		case '/':
			if segment.Len() == 0 {
				return nil, invalidPath
			}
			segments = append(segments, segment.String())
			segment.Reset()
		case 0:
			return nil, invalidPath
		default:
			segment.WriteRune(char)
		}
	}
	if escaped {
		return nil, invalidPath
	}
	if segment.Len() > 0 {
		segments = append(segments, segment.String())
	}
	if len(segments) == 0 {
		return nil, invalidPath
	}
	return segments, nil
}
