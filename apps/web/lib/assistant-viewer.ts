export function assistantViewer(accessToken: string): string {
  // The gateway uses this same subject. It is only a UI/cache identity, not an authorization check.
  const payload = accessToken.split('.')[1];
  if (!payload) throw new Error('Missing assistant viewer identity.');
  const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (
    !claims ||
    typeof claims !== 'object' ||
    !('sub' in claims) ||
    typeof claims.sub !== 'string' ||
    !claims.sub.trim() ||
    claims.sub.length > 200
  ) {
    throw new Error('Missing assistant viewer identity.');
  }
  return claims.sub;
}
