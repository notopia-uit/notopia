-- +goose Up
CREATE TABLE workspace_template_folders (
    workspace_id UUID PRIMARY KEY REFERENCES workspaces (id) ON DELETE CASCADE,
    folder_id UUID NOT NULL REFERENCES folders (id) ON DELETE CASCADE
);

CREATE INDEX workspace_template_folders_folder_id_idx ON workspace_template_folders (folder_id);

-- +goose Down
DROP TABLE workspace_template_folders;
