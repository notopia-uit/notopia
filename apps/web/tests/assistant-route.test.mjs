import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assistantCapabilities, assistantHref, assistantRoute } from '../lib/assistant-route.ts';
import { assistantViewer } from '../lib/assistant-viewer.ts';

const workspaceId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';

test('assistant discovery and detail URLs round-trip without accepting another workspace or extra segments', () => {
  assert.deepEqual(assistantRoute(assistantHref(workspaceId), workspaceId), {
    valid: true, sessionId: undefined,
  });
  assert.deepEqual(assistantRoute(assistantHref(workspaceId, sessionId), workspaceId), {
    valid: true, sessionId,
  });
  for (const path of [
    `/workspace/other/assistant/${sessionId}`,
    `${assistantHref(workspaceId)}/invalid`,
    `${assistantHref(workspaceId, sessionId)}/extra`,
  ]) assert.equal(assistantRoute(path, workspaceId).valid, false);
});

test('workspace role hints follow the current item permission matrix and unknown roles fail closed', () => {
  assert.deepEqual(assistantCapabilities('viewer'), { canRead: true, canWrite: false, canDelete: false });
  for (const role of ['owner', 'editor']) {
    assert.deepEqual(assistantCapabilities(role), { canRead: true, canWrite: true, canDelete: true });
  }
  assert.deepEqual(assistantCapabilities('unknown'), { canRead: false, canWrite: false, canDelete: false });
});

test('the viewer uses the gateway subject, not the local auth session ID', () => {
  const token = (claims) => `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;
  assert.equal(assistantViewer(token({ sub: 'gateway-user', id: 'different-local-user' })), 'gateway-user');
  for (const value of ['invalid', token({}), token({ sub: ' ' }), token({ sub: 'x'.repeat(201) })]) {
    assert.throws(() => assistantViewer(value));
  }
});
