package app

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestTemplateFolderPathRoundTrip(t *testing.T) {
	path := []string{"Projects", `A/B\C`, " Templates "}
	serialized := WorkspaceTemplates{
		FolderID: nil,
		Path:     path,
		Active:   true,
		Notes:    nil,
	}.FolderPath()
	require.NotNil(t, serialized)
	require.Equal(t, `Projects/A\/B\\C/ Templates /`, *serialized)

	parsed, err := parseTemplateFolderPath(*serialized)
	require.NoError(t, err)
	require.Equal(t, path, parsed)

	parsed, err = parseTemplateFolderPath("Templates")
	require.NoError(t, err)
	require.Equal(t, []string{"Templates"}, parsed)
}

func TestTemplateFolderPathRejectsInvalidPaths(t *testing.T) {
	for _, path := range []string{"", "/", "/Templates", "Templates//", "Templates\\", `Templates\q`} {
		t.Run(path, func(t *testing.T) {
			_, err := parseTemplateFolderPath(path)
			require.Error(t, err)
		})
	}
}
