import type { NoteWorkspaceRole } from '@notopia-uit/api-gen';

export const assistantId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assistantHref(workspaceId: string, sessionId?: string) {
  const base = `/workspace/${encodeURIComponent(workspaceId)}/assistant`;
  return sessionId ? `${base}/${encodeURIComponent(sessionId)}` : base;
}

export function assistantRoute(pathname: string, workspaceId: string) {
  const base = assistantHref(workspaceId);
  if (pathname === base || pathname === `${base}/`) return { valid: true, sessionId: undefined };
  const sessionId = pathname.startsWith(`${base}/`) ? pathname.slice(base.length + 1) : '';
  return { valid: assistantId.test(sessionId), sessionId: sessionId || undefined };
}

// UI hints mirror the current workspace-item policy. Every API call still authorizes independently.
export function assistantCapabilities(role: NoteWorkspaceRole) {
  const writable = role === 'owner' || role === 'editor';
  return { canRead: writable || role === 'viewer', canWrite: writable, canDelete: writable };
}
