# AI Tool Runtime 04 — Native Tool Approval Design

**Status:** Tasks 1–6 complete on 2026-12-16. Stage 04 passes for the separately authorized SDK 6/Redis implementation: final real PostgreSQL/Redis verification passed 196 tests with zero skips, including concurrent full-service decisions and executor fencing. Browser/build evidence and live-stack limitations are scoped in the plan. No sensitive product tool or Workflow adoption. Stage 01 remains no-go.
**Plan:** [Implementation](../plans/2026-12-14-ai-tool-runtime-04-approval.md).
**Depends on:** Stages 02–03 complete; Stage 01 remains no-go. Starting this stage requires resolving that gate or separately authorizing the retained SDK 6/current-runtime path.

## Goal and decisions

Use native SDK approval from tool definition through UI response and continuation.
There is **no dedicated approval endpoint**, separate approval transport, or model-generated
“ask permission” tool. Extend the existing assistant transport and run handler.
Do not adopt Workflow or add a production mutation in this stage.

The five responsibilities below describe the original gaps and the implemented
Task 1–5 behavior, including live-only card rendering:

| Layer        | Current behavior                                                  | Required behavior                                                                       |
| ------------ | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| SDK          | Native approval already works in compatibility tests              | Keep `needsApproval`, native tool parts and `addToolApprovalResponse`                   |
| Transport    | Accepts new prompts or explicit browser results                   | Also extract fresh native approval decisions into a bounded request                     |
| HTTP         | `POST .../runs` always admits a new prompt                        | Distinguish new prompt from approval continuation without admitting another run         |
| Server state | Tracks running/browser-result waits                               | Persist exact pending approvals and atomically consume decisions                        |
| Runner/UI    | Automatic submission disabled; clears task after its browser loop | Retain the live run while waiting; coordinate automatic continuation with Stop/deadline |

## Verified SDK baseline

Installed `ai 6.0.347` and `@ai-sdk/react 3.0.350` support:

- Tool `needsApproval: true`.
- Native `approval-requested` and `approval-responded` UI tool states.
- `addToolApprovalResponse({ id, approved })`.
- `lastAssistantMessageIsCompleteWithApprovalResponses` as the automatic submission predicate.

Approve and deny both passed through real `Chat` plus `DefaultChatTransport` to the
same mock HTTP route; manual submission passed too. The application transport now
accepts it only under a matching live runner fence; unowned native responses are
rejected. See the plan for evidence and limitations.
Do not copy the SDK 7 WorkflowAgent cookbook into the SDK 6 runtime.

## End-to-end flow

```text
Server tool policy requires approval
  → SDK emits native approval request; executor has not run
  → server stores exact pending call before forwarding actionable UI chunks
  → stream ends, but application run stays active awaiting approval
  → card invokes addToolApprovalResponse({ id, approved })
  → native automatic submission uses existing assistant transport
  → transport extracts decisions and binds the current session/run/task
  → existing POST .../sessions/{sessionId}/runs receives continuation
  → server authorizes and atomically consumes the pending decision
  → reconstruct native response using server-owned history
  → same run resumes, without another admission or credit
  → approved executor runs after live access recheck; denied executor never runs
```

## Existing-route contract

Extend `POST /ai/workspaces/{workspaceId}/sessions/{sessionId}/runs` with two
mutually exclusive bodies:

1. Existing `SendAiSessionMessage`: one user message, optional note/tool definitions.
2. `SubmitAiApprovalResponse`: `{ runId, taskId, approvalId, approved }`, one native
   approval decision for one pending backend tool call.

Keep the new-prompt body backward compatible. Approval input contains no replacement
history, tool input, acting identity, workspace override, new prompt, or document snapshot.
The gateway supplies the user; path supplies workspace/session; stored state supplies
the original tool call/input. No new public action/batch identifier or approval token.
Existing browser-result tokens and `/client-results` retain their current purpose.

The transport extracts exactly one live decision, not historical approval parts.
The approval ID must match the single current pending approval. This stage permits
one pending backend approval per model round: detect and reject unexpected multiple
requests before exposing actionable cards or executing tools. Never silently choose
one or discard other decisions. The native completion predicate can wait for all
approval parts, so the server and client must both enforce this invariant.
Repeated single-approval rounds are supported; browser-result batches are unchanged.
Bound input to existing request byte limits and approval IDs to 200 nonblank characters.
Preserve SSE for the successful continuation.

The legacy `POST .../messages` alias remains new-prompt-only; do not accidentally broaden
it when changing the `runs` handler. No change to legacy `POST /ai` is required.

First valid decision submission claims one continuation. An identical duplicate returns
a stable `409 approvalAlreadyApplied`, with no second model request or executor; a
conflicting submission returns `409 approvalDecisionConflict`. Do not replay a live
stream to satisfy a retry. Scope/ownership checks precede disclosing either outcome.
Missing scoped records return 404; wrong initiator/revoked write access 403; expired,
cancelled or stale decisions 409; dependency failures remain safe errors.

## Server authority and lifecycle

For the retained runtime, extend the existing Redis task authority rather than adding a
second approval state machine/table. Store pending approval ID, tool-call ID, tool name,
original SDK call input, bounded server preview and decision state, with existing
owner/run binding, revision, fixed deadline and step budget. PostgreSQL remains the
application run/history record, not a competing decision-consumption authority.

Introduce explicit `awaiting-approval` run/task status. Update active-run uniqueness,
admission/deletion checks, reconciliation, terminal cancellation, response mappings and
leases so waiting still blocks another run. Keep the existing generation deadline;
waiting does not reserve a provider connection indefinitely or extend validity.
Release stream concurrency while waiting and reacquire on continuation, without another
monthly debit or billing reservation.

Persist pending state and the application checkpoint before publishing actionable
approval chunks. Buffer the necessary native tool-input/approval chunks until this
succeeds. Atomic Redis decision claim validates owner, task/run, exact approval ID, revision,
deadline and prior decision. Use server-owned messages and original input to construct
the SDK response. No approval may be inferred from missing data or a failed dependency.
Recheck live permissions immediately before approved execution.

Redis and PostgreSQL are not atomic together. If checkpointing or continuation fails
after the claim, fence the run and record an interrupted/failed outcome; do not replay an
uncertain sensitive execution automatically. Reuse existing reconciliation/compensation
patterns and log failures. Single decision consumption is **not** exactly-once mutation
execution; owning-service idempotency remains Stage 06.

## Runner and UI

The card calls `chat.addToolApprovalResponse`, not a custom approval fetch. Configure
the native automatic predicate with the runner's live-run fence. Do not enable generic
automatic tool-result submission: browser operations remain under the explicit runner loop.

Retain task/run ownership and the original cancellation/deadline guard throughout
`awaiting-approval` and `deciding`. A temporary stream finish must not run terminal
cleanup. The automatic request and resulting stream must be tracked by the same runner
coordinator; errors and final completion settle it once. Stop/dispose fences later
decisions, aborts active continuation and cancels the existing run.

Render a bounded, server-derived target/effect preview. Disable controls while deciding
or after denial, expiry, cancellation or consumption. Historical approval parts are
display-only, including after reload; do not restore active decisions from history.
Multiple pending cards submit automatically only once the current set is complete.
No browser handler executes a backend mutation.

Three decisions remain independent:

1. **Approve/Deny:** authorize an attempt at the displayed backend action.
2. **Accept/Discard:** review browser document proposals.
3. **Commit:** persist the reviewed document through the existing product flow.

## Policy, scope and future Workflow migration

Read tools remain automatic. Existing browser open/edit behavior remains unchanged;
native approval is not a replacement for browser readiness/result handoffs.
Only a deterministic test-only sensitive tool exercises the new path. No new production
create/move/delete tool or presenter is selected.

Stage 05 preserves this native client API, existing-route contract and authenticated
decision boundary while replacing Redis orchestration with private Workflow resume.
Do not expose Workflow hooks or sign-in secrets to the browser. Any signing mechanism
is defense in depth only after pinned-version verification, never authorization itself.

## Exit

Approval and denial work through native client APIs and the existing run route; exact
pending decisions are initiator-only, atomic and safe under retries/Stop/expiry.
Real-store concurrency establishes single consumption; tests establish no execution on
denial and no additional debit. Editor review remains independent. All unresolved
production/live-stack limitations are reported; no Workflow adoption or product
mutation is implied.
