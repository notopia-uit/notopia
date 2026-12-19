import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  zCancelAiSessionRunBody,
  zCreateAiEditorGenerationBody,
  zCreateAiSessionRunBody,
  zSubmitAiClientActionResultBody,
} from '../../../packages/api-gen/src/zod.gen.ts';

const spec = JSON.parse(readFileSync(new URL('../../bundled/ai.json', import.meta.url), 'utf8'));
const generated = new URL('../../../packages/api-gen/src/', import.meta.url);
const sdk = readFileSync(new URL('sdk.gen.ts', generated), 'utf8');
const hooks = readFileSync(new URL('@tanstack/react-query.gen.ts', generated), 'utf8');
const base = '/ai/workspaces/{workspaceId}/sessions/{sessionId}/runs';
const operations = [
  ['/ai/editor/generations', 'createAiEditorGeneration', 'CreateEditorGeneration'],
  [base, 'createAiSessionRun', 'AiRunRequest'],
  [`${base}/{runId}/client-results`, 'submitAiClientActionResult', 'SubmitAiClientActionResult'],
  [`${base}/{runId}/cancel`, 'cancelAiSessionRun', 'CancelAiRun'],
];
function dereference(value) {
  if (!value.$ref) return value;
  return value.$ref.slice(2).split('/').reduce((node, key) => node[key], spec);
}
const taskId = '00000000-0000-4000-8000-000000000115';
const noteId = '00000000-0000-4000-8000-000000000113';

test('split operations are authenticated closed contracts; legacy mutations are removed', () => {
  for (const [path, operationId, schema] of operations) {
    const operation = spec.paths[path].post;
    assert.equal(operation.operationId, operationId);
    assert.deepEqual(operation.security, [{ Oauth2: ['openid'] }, { OIDC: ['openid'] }]);
    assert.equal(
      operation.requestBody.content['application/json'].schema.$ref,
      `#/components/schemas/${schema}`,
    );
    const requestSchema = spec.components.schemas[schema];
    if (requestSchema.oneOf) {
      for (const variant of requestSchema.oneOf) {
        assert.equal(dereference(variant).additionalProperties, false);
      }
    } else {
      assert.equal(requestSchema.additionalProperties, false);
    }
    assert.ok(operation.responses['413']);
  }
  assert.equal(spec.paths['/ai'], undefined);
  assert.equal(spec.paths['/ai/workspaces/{workspaceId}/sessions/{sessionId}/messages'].post, undefined);
  assert.deepEqual(
    Object.keys(spec.components.schemas.CancelAiRun.properties),
    ['taskId'],
  );
  assert.equal(spec.components.schemas.CreateEditorGeneration.properties.assistantMode, undefined);
  assert.equal(spec.components.schemas.SubmitAiClientActionResult.properties.messages, undefined);
  assert.equal(spec.components.schemas.SubmitAiClientActionResult.properties.actionId, undefined);
  assert.equal(Object.keys(spec.paths).some((path) => path.includes('{actionId}')), false);
  const resultPath = spec.paths[`${base}/{runId}/client-results`];
  assert.deepEqual(
    resultPath.parameters.map((parameter) => dereference(parameter).name),
    ['workspaceId', 'sessionId', 'runId'],
  );
});

test('generated stream SDK methods have no query mutations; cancel retains JSON mutation and 204', () => {
  for (const [path, operationId] of operations.slice(0, 3)) {
    assert.ok(dereference(spec.paths[path].post.responses['200']).content['text/event-stream']);
    assert.match(sdk, new RegExp(`export const ${operationId} = [^\\n]+\\.sse\\.post`));
    assert.doesNotMatch(hooks, new RegExp(`export const (use)?${operationId}Mutation`, 'i'));
  }
  assert.ok(spec.paths[`${base}/{runId}/cancel`].post.responses['204']);
  assert.equal(spec.paths[`${base}/{runId}/cancel`].post.responses['200'], undefined);
  assert.match(sdk, /export const cancelAiSessionRun = [^\n]+client\)\.post/);
  assert.match(hooks, /export const cancelAiSessionRunMutation/);
});

test('generated editor and admission types accept their distinct message envelopes', () => {
  const message = { id: 'prompt-123', role: 'user', parts: [{ type: 'text', text: 'Explain this note' }] };
  assert.equal(zCreateAiEditorGenerationBody.safeParse({ messages: [message], noteId }).success, true);
  assert.equal(zCreateAiSessionRunBody.safeParse({ message, noteId }).success, true);
  assert.equal(zCreateAiEditorGenerationBody.safeParse({ message }).success, false);
  assert.equal(zCreateAiSessionRunBody.safeParse({ messages: [message] }).success, false);
  assert.equal(zCreateAiSessionRunBody.safeParse({ message: { ...message, role: 'assistant' } }).success, false);
});

test('generated batch results preserve proof and supported outputs; schema retains the true-only constraint', () => {
  const body = {
    taskId,
    token: 'example-one-shot-token-not-a-real-credential',
    noteId,
    results: [
      { toolCallId: 'call-open', toolName: 'openNoteForEditing', output: { noteId, ready: true } },
      { toolCallId: 'call-edit', toolName: 'applyDocumentOperations', output: { status: 'ok' } },
    ],
  };
  assert.equal(zSubmitAiClientActionResultBody.safeParse(body).success, true);
  for (const output of [{ status: 'ok' }, { noteId, ready: 'true' }]) {
    const results = [{ ...body.results[0], output }];
    assert.equal(zSubmitAiClientActionResultBody.safeParse({ ...body, results }).success, false);
  }
  assert.equal(zSubmitAiClientActionResultBody.safeParse({ ...body, results: [] }).success, false);
  assert.equal(zSubmitAiClientActionResultBody.safeParse({ ...body, token: 'short' }).success, false);
  const ready = spec.components.schemas.AiOpenNoteOutput.properties.ready;
  assert.equal(ready.type, 'boolean');
  assert.deepEqual(ready.not, { const: false });
  // Generated validators omit this JSON Schema constraint; handlers must enforce it.
  assert.equal(zSubmitAiClientActionResultBody.safeParse({
    ...body,
    results: [{ ...body.results[0], output: { noteId, ready: false } }],
  }).success, true);
  assert.equal(zCancelAiSessionRunBody.safeParse({ taskId }).success, true);
  assert.equal(zCancelAiSessionRunBody.safeParse({}).success, false);
});

test('native approval decisions reuse the existing run operation with named exclusive schemas', () => {
  const request = spec.components.schemas.AiRunRequest;
  assert.deepEqual(request.oneOf, [
    { $ref: '#/components/schemas/SendAiSessionMessage' },
    { $ref: '#/components/schemas/SubmitAiApprovalResponse' },
  ]);
  const approval = spec.components.schemas.SubmitAiApprovalResponse;
  assert.deepEqual(approval.required, ['runId', 'taskId', 'approvalId', 'approved']);
  assert.equal(approval.additionalProperties, false);
  assert.equal(approval.properties.approvalId.maxLength, 200);
  assert.equal(approval.properties.approvalId.pattern, '\\S');
  assert.equal(approval.properties.approved.type, 'boolean');
  assert.equal(approval.properties.approvals, undefined);
  for (const approved of [true, false]) {
    assert.equal(zCreateAiSessionRunBody.safeParse({
      runId: noteId, taskId, approvalId: 'approval-123', approved,
    }).success, true);
  }
  for (const invalid of [
    { approvalId: '', approved: true },
    { approvalId: ' ', approved: true },
    { approvalId: 'a'.repeat(201), approved: true },
    { approvalId: 'a', approved: 'true' },
    { approvalId: 'a' },
    { approved: true },
    { approvals: [{ id: 'a', approved: true }] },
  ]) {
    assert.equal(zCreateAiSessionRunBody.safeParse({ runId: noteId, taskId, ...invalid }).success, false);
  }
  assert.equal(Object.keys(spec.paths).some((path) => path.includes('/approvals')), false);
   assert.equal(spec.paths['/ai/workspaces/{workspaceId}/sessions/{sessionId}/messages'].post, undefined);
  // Generated Zod strips extra properties; HTTP validation must enforce closed/exclusive bodies.
  assert.equal(zCreateAiSessionRunBody.safeParse({
    runId: noteId, taskId, approvalId: 'a', approved: true, userId: 'forged',
  }).success, true);
});

test('observation operations are read-only authenticated snapshots, not executable replay', () => {
  for (const path of [`${base}/{runId}`, `${base}/{runId}/events`]) {
    assert.deepEqual(spec.paths[path].get.security, [{ Oauth2: ['openid'] }, { OIDC: ['openid'] }]);
    assert.equal(spec.paths[path].post, undefined);
  }
  const observation = spec.components.schemas.AiRunObservation;
  assert.equal(observation.additionalProperties, false);
  assert.deepEqual(observation.properties.displayOnly.not, { const: false });
  assert.equal(observation.properties.hookToken, undefined);
  assert.equal(observation.properties.token, undefined);
  assert.match(sdk, /export const observeAiRunEvents = [^\n]+\.sse\.get/);
  assert.doesNotMatch(hooks, /export const observeAiRunEvents(Query|Options|Infinite)/);
  assert.match(hooks, /export const getAiRunStatusOptions/);
  assert.match(spec.paths[`${base}/{runId}/events`].get.description, /display/i);
});
