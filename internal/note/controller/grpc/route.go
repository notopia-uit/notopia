package grpc

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/notopia-uit/notopia/internal/note/app"
	"github.com/notopia-uit/notopia/internal/note/errs"
	"github.com/notopia-uit/notopia/pkg/pb"
)

// NOTE: This might be deleted
func (s *ServiceServer) GetNoteName(ctx context.Context, req *pb.GetNoteNameRequest) (*pb.GetNoteNameResponse, error) {
	return nil, errs.Unimplemented
}

func (s *ServiceServer) GetNote(
	ctx context.Context,
	req *pb.GetNoteRequest,
) (*pb.GetNoteResponse, error) {
	noteID, err := uuid.Parse(req.Id)
	if err != nil {
		return nil, errs.NewInvalid(fmt.Sprintf("invalid note id: %v", err))
	}
	note, err := s.app.Queries.GetNote.Handle(ctx, &app.GetNote{
		ID:             noteID,
		ExcludeTrashed: req.ExcludeTrashed,
		UserID:         req.UserId,
	})
	if err != nil {
		return nil, err
	}
	noteDTO := toNoteDTO(note)
	return &pb.GetNoteResponse{
		Note: noteDTO,
	}, nil
}

func (s *ServiceServer) GetWorkspaceByNote(
	ctx context.Context,
	req *pb.GetWorkspaceByNoteRequest,
) (*pb.GetWorkspaceByNoteResponse, error) {
	noteID, err := uuid.Parse(req.NoteId)
	if err != nil {
		return nil, errs.NewInvalid(fmt.Sprintf("invalid note id: %v", err))
	}
	workspace, err := s.app.Queries.GetWorkspaceByNote.Handle(ctx, &app.GetWorkspaceByNote{
		NoteID: noteID,
		UserID: req.UserId,
	})
	if err != nil {
		return nil, err
	}
	workspaceDTO := toWorkspaceDTO(&workspace)
	return &pb.GetWorkspaceByNoteResponse{
		Workspace: workspaceDTO,
	}, nil
}

func (s *ServiceServer) BatchGetNoteWorkspaces(
	ctx context.Context,
	req *pb.BatchGetNoteWorkspacesRequest,
) (*pb.BatchGetNoteWorkspacesResponse, error) {
	ids := make([]uuid.UUID, 0, len(req.NoteIds))
	for _, raw := range req.NoteIds {
		id, err := uuid.Parse(raw)
		if err != nil {
			return nil, errs.NewInvalid(fmt.Sprintf("invalid note id: %v", err))
		}
		ids = append(ids, id)
	}
	result, err := s.app.Queries.BatchGetNoteWorkspaces.Handle(ctx, &app.BatchGetNoteWorkspaces{NoteIDs: ids})
	if err != nil {
		return nil, err
	}
	out := make(map[string]string, len(result))
	for noteID, workspaceID := range result {
		out[noteID.String()] = workspaceID.String()
	}
	return &pb.BatchGetNoteWorkspacesResponse{WorkspaceIds: out}, nil
}

func (s *ServiceServer) GetWorkspaceTree(
	ctx context.Context,
	req *pb.GetWorkspaceTreeRequest,
) (*pb.GetWorkspaceTreeResponse, error) {
	if req == nil || req.UserId == "" || req.Depth < 1 || req.Depth > 3 {
		return nil, errs.NewInvalid("user id and a tree depth between 1 and 3 are required")
	}
	workspaceID, err := uuid.Parse(req.WorkspaceId)
	if err != nil {
		return nil, errs.NewInvalid("invalid workspace id")
	}
	var rootFolderID uuid.UUID
	if req.RootFolderId != nil {
		rootFolderID, err = uuid.Parse(*req.RootFolderId)
		if err != nil || rootFolderID == uuid.Nil {
			return nil, errs.NewInvalid("invalid root folder id")
		}
	}
	tree, err := s.app.Queries.GetWorkspaceTree.Handle(ctx, &app.GetWorkspaceTree{
		UserID:         req.UserId,
		WorkspaceID:    workspaceID,
		RootFolderID:   rootFolderID,
		Depth:          uint(req.Depth),
		IncludeTrashed: false,
		Sort: app.GetWorkspaceTreeSort{
			Name:      app.SortOrderUnspecified,
			CreatedAt: app.SortOrderUnspecified,
			UpdatedAt: app.SortOrderUnspecified,
		},
	})
	if err != nil {
		return nil, err
	}
	return &pb.GetWorkspaceTreeResponse{Root: toWorkspaceTreeDTO(tree)}, nil
}

func (s *ServiceServer) CheckTemplateInsertion(
	ctx context.Context, req *pb.CheckTemplateInsertionRequest,
) (*pb.CheckTemplateInsertionResponse, error) {
	destinationNoteID, err := uuid.Parse(req.DestinationNoteId)
	if err != nil {
		return nil, errs.NewInvalid("invalid destination note id")
	}
	templateNoteID, err := uuid.Parse(req.TemplateNoteId)
	if err != nil {
		return nil, errs.NewInvalid("invalid template note id")
	}
	_, err = s.app.Queries.CheckTemplateInsertion.Handle(ctx, &app.CheckTemplateInsertion{
		UserID:            req.UserId,
		DestinationNoteID: destinationNoteID,
		TemplateNoteID:    templateNoteID,
	})
	if err != nil {
		return nil, err
	}
	return &pb.CheckTemplateInsertionResponse{}, nil
}
