export function gatewayUserId(accessToken: string): string | undefined {
  // The gateway uses this same subject; decoding it here only scopes UI state.
  const payload = accessToken.split('.')[1];
  if (!payload) return undefined;

  let claims: unknown;
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  if (
    !claims ||
    typeof claims !== 'object' ||
    !('sub' in claims) ||
    typeof claims.sub !== 'string' ||
    !claims.sub.trim() ||
    claims.sub.length > 200
  ) {
    return undefined;
  }
  return claims.sub;
}
