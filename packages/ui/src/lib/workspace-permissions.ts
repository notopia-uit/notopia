import { NoteWorkspaceRole } from '@notopia-uit/api-gen';

export function canEditWorkspace(role: NoteWorkspaceRole | undefined): boolean {
  return role === NoteWorkspaceRole.OWNER || role === NoteWorkspaceRole.EDITOR;
}
