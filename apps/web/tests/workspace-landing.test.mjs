import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  getResumeWorkspaceId,
  workspaceResumeCookieName,
  workspaceResumePath,
  workspaceSignInDestination,
} from '../lib/workspace-landing.ts';

test('sign-in preserves workspace links and falls back to resume for other destinations', () => {
  const link = '/workspace/a/note/b?highlight=hello%20world#section';
  assert.equal(workspaceSignInDestination(link), link);
  assert.equal(workspaceSignInDestination('/workspace'), '/workspace');

  for (const next of [
    undefined,
    [link, '/workspace'],
    '//other.invalid/workspace',
    'https://other.invalid/workspace',
    '/\\other.invalid/workspace',
    '/\t/other.invalid/workspace',
    '/workspace/%2e%2e/api/auth/logout',
    '/workspace/%2Fother.invalid',
    '/workspaces',
  ]) {
    assert.equal(workspaceSignInDestination(next), workspaceResumePath);
  }
});

test('resume only chooses a current workspace, preferring the last visit', () => {
  const first = { workspace: { id: 'first' } };
  const recent = { workspace: { id: 'recent' } };

  assert.equal(getResumeWorkspaceId([first, recent], 'recent'), 'recent');
  assert.equal(getResumeWorkspaceId([first, recent], 'removed'), undefined);
  assert.equal(getResumeWorkspaceId([first, recent]), undefined);
  assert.equal(getResumeWorkspaceId([first], 'removed'), 'first');
  assert.equal(getResumeWorkspaceId([], 'recent'), undefined);
  assert.notEqual(workspaceResumeCookieName('alice'), workspaceResumeCookieName('bob'));
});
