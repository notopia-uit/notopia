export function resolveToolExecutionPolicy(toolName: string, sensitiveTools: ReadonlySet<string>) {
  if (toolName === 'openNoteForEditing' || toolName === 'applyDocumentOperations') {
    return 'browser' as const;
  }
  if (
    [
      'searchNotes',
      'getNote',
      'getNoteWorkspace',
      'readIndexedNoteContent',
      'listWorkspaces',
    ].includes(toolName)
  ) {
    return 'automatic' as const;
  }
  return sensitiveTools.has(toolName) ? ('approval' as const) : ('automatic' as const);
}
