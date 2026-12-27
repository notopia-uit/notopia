export const workspaceResumePath = '/workspace?resume=1';

export function workspaceSignInDestination(next: string | string[] | undefined): string {
  if (
    typeof next !== 'string' ||
    !next.startsWith('/') ||
    next.startsWith('//') ||
    next.includes('\\')
  ) {
    return workspaceResumePath;
  }

  const origin = 'https://notopia.invalid';
  const destination = new URL(next, origin);
  const { pathname, search, hash } = destination;
  if (
    destination.origin !== origin ||
    (pathname !== '/workspace' && !pathname.startsWith('/workspace/')) ||
    /%2f|%5c/i.test(pathname)
  ) {
    return workspaceResumePath;
  }

  return `${pathname}${search}${hash}`;
}

export function workspaceResumeCookieName(userId: string): string {
  return `notopia-last-workspace-${Buffer.from(userId).toString('base64url')}`;
}

export function getResumeWorkspaceId(
  workspaces: readonly { workspace: { id: string } }[],
  lastWorkspaceId?: string
): string | undefined {
  const remembered = workspaces.find(({ workspace }) => workspace.id === lastWorkspaceId);
  if (remembered) return remembered.workspace.id;
  if (workspaces.length === 1) return workspaces[0].workspace.id;
  return undefined;
}
