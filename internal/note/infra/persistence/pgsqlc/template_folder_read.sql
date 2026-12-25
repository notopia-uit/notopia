-- name: ReadWorkspaceTemplates :many
WITH RECURSIVE ancestors AS (
    SELECT f.parent_id, ARRAY[f.id] AS visited, ARRAY[f.name] AS path,
           (f.trashed_at IS NULL AND f.parent_id IS NOT NULL) AS active
    FROM workspace_template_folders s
    JOIN folders f ON f.id = s.folder_id AND f.workspace_id = s.workspace_id
    WHERE s.workspace_id = sqlc.arg('workspace_id')
    UNION ALL
    SELECT f.parent_id, array_append(a.visited, f.id),
           CASE WHEN f.parent_id IS NULL THEN a.path ELSE array_prepend(f.name, a.path) END,
           a.active AND f.trashed_at IS NULL
    FROM ancestors a
    JOIN folders f ON f.id = a.parent_id
    WHERE f.workspace_id = sqlc.arg('workspace_id') AND NOT f.id = ANY(a.visited)
)
SELECT w.id AS workspace_id, s.folder_id,
       COALESCE(a.path, ARRAY[]::text[])::text[] AS path,
       COALESCE(a.active, false)::boolean AS active,
       n.id AS note_id, n.name AS note_name
FROM workspaces w
LEFT JOIN workspace_template_folders s ON s.workspace_id = w.id
LEFT JOIN ancestors a ON a.parent_id IS NULL
LEFT JOIN notes n ON sqlc.arg('include_notes')::boolean AND a.active
    AND n.folder_id = s.folder_id AND n.trashed_at IS NULL
    AND n.id IS DISTINCT FROM sqlc.narg('exclude_note_id')::uuid
    AND strpos(lower(n.name), lower(sqlc.arg('search')::text)) > 0
WHERE w.id = sqlc.arg('workspace_id') AND w.deleted_at IS NULL
ORDER BY lower(n.name), n.name, n.id;

-- name: ReadTemplateInsertion :one
WITH RECURSIVE destination AS (
    SELECT f.workspace_id, f.id AS folder_id, s.folder_id AS template_folder_id
    FROM notes n
    JOIN folders f ON f.id = n.folder_id
    JOIN workspaces w ON w.id = f.workspace_id AND w.deleted_at IS NULL
    LEFT JOIN workspace_template_folders s ON s.workspace_id = w.id
    WHERE n.id = sqlc.arg('destination_note_id') AND n.trashed_at IS NULL
), ancestors AS (
    SELECT f.id AS start_id, f.parent_id
    FROM destination d
    JOIN folders f ON f.workspace_id = d.workspace_id
        AND (f.id = d.folder_id OR (f.id = d.template_folder_id AND f.parent_id IS NOT NULL))
    WHERE f.trashed_at IS NULL
    UNION
    SELECT a.start_id, f.parent_id
    FROM ancestors a
    JOIN folders f ON f.id = a.parent_id AND f.trashed_at IS NULL
    JOIN destination d ON d.workspace_id = f.workspace_id
)
SELECT d.workspace_id,
       EXISTS (
           SELECT 1 FROM notes n
           JOIN ancestors a ON a.start_id = n.folder_id AND a.parent_id IS NULL
           WHERE n.id = sqlc.arg('template_note_id') AND n.id <> sqlc.arg('destination_note_id')
             AND n.folder_id = d.template_folder_id AND n.trashed_at IS NULL
       ) AS eligible
FROM destination d
WHERE EXISTS (
    SELECT 1 FROM ancestors a WHERE a.start_id = d.folder_id AND a.parent_id IS NULL
);
