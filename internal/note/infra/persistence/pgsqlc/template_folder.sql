-- name: ResolveTemplateFolderPath :many
WITH RECURSIVE matches AS (
    SELECT f.id, 0 AS depth
    FROM folders f
    WHERE f.workspace_id = sqlc.arg('workspace_id')
      AND f.parent_id IS NULL AND f.trashed_at IS NULL
    UNION ALL
    SELECT f.id, m.depth + 1
    FROM matches m
    JOIN folders f ON f.parent_id = m.id
    WHERE f.workspace_id = sqlc.arg('workspace_id') AND f.trashed_at IS NULL
      AND f.name COLLATE "C" = (sqlc.arg('path')::text[])[m.depth + 1]
)
SELECT f.id FROM matches m
JOIN folders f ON f.id = m.id
WHERE m.depth = cardinality(sqlc.arg('path')::text[])
LIMIT 2
FOR KEY SHARE OF f;

-- name: SetTemplateFolder :exec
INSERT INTO workspace_template_folders (workspace_id, folder_id)
VALUES (sqlc.arg('workspace_id'), sqlc.arg('folder_id'))
ON CONFLICT (workspace_id) DO UPDATE SET folder_id = EXCLUDED.folder_id;

-- name: ClearTemplateFolder :exec
DELETE FROM workspace_template_folders WHERE workspace_id = sqlc.arg('workspace_id');
