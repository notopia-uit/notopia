# AI Tool Runtime 04 — Native Tool Approval Design

**Status:** Proposed; no new mutation selected.
**Plan:** [Implementation](../plans/2026-12-14-ai-tool-runtime-04-approval.md).
**Depends on:** Stages 01–03.

## Decision model

Use the selected AI SDK's native tool-approval protocol, not a free-text “yes” convention or a separate model-generated approval tool. The exact API is pinned by stage 01; SDK 6 and SDK 7 documentation must not be mixed.

Native SDK approval describes model/tool state. It does not authenticate the human. The application must bind a decision to a server-recorded exact pending call and the original run initiator.

## Policy and preview

- Existing read tools stay automatic unless a separately reviewed policy says otherwise.
- Sensitive backend actions require an action-specific policy and useful preview before execution.
- The server records tool name, original validated call input, target/destination, policy/preview version, owner, workspace/session/run, call/approval identity, deadline and decision state.
- A changed input, destination or precondition requires a new approval; never silently apply an old decision to a different call.
- Preview data is bounded and authorized. Show action effects and limitations; do not expose raw secrets or arbitrary unescaped model markup.
- No production mutation is added merely to demonstrate approval. A deterministic test-only sensitive tool can exercise the protocol.

## Decision endpoint

`POST .../runs/{runId}/approvals/{approvalId}/decision` accepts approve/deny and the exact pending revision/binding needed by the selected protocol. The gateway supplies identity; route IDs are not sufficient authorization.

Validate session/workspace ownership, initiating user, current write capability, pending call, deadline and unchanged input before consuming the decision. Server authority comes from stored pending state, not a client echo of tool input or an approval card. Duplicate identical submissions return a stable outcome without another execution; conflicting or stale decisions return a safe conflict. Denial never executes the tool.

If the selected SDK supports cryptographic approval binding, use it as defense in depth only after verifying version support. Do not rely on that mechanism instead of authorization; never expose an application signing secret to the browser or serialize it into workflow history.

## Three independent decisions

1. **Approve/Deny:** permission to attempt the displayed sensitive action.
2. **Accept/Discard:** review of a browser editor's proposed changes.
3. **Commit:** separate existing product persistence action.

Approval does not guarantee success, grant future access, commit a document or imply rollback. Recheck live permissions immediately before execution.

## Time and history

Preserve the original fixed admission deadline and cumulative model-step budget by default. Expired decisions cannot revive a run or debit a second credit. A longer bounded approval-wait budget requires an explicit policy decision, lease/accounting design and tests before implementation.

Store sanitized decisions for attribution/audit and rendering, not executable hooks/tokens. Shared readers may see authorized history; another writer cannot approve the initiator's live run.

## Exit

Native approval states render correctly, exact-call authenticated decisions are one-shot, denial has no side effects, and editor review remains independent. Workflow will take over the same application approval boundary in stage 05.
