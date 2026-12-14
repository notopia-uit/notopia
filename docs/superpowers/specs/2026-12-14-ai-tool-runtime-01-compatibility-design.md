# AI Tool Runtime 01 — Compatibility Design

**Status:** SDK 6/Workflow Nx/Rspack candidate passed Postgres, Alpine container, two-worker and restore proofs on 2026-12-14. No-go: actual service image build fails; real-provider and live authenticated editor/deployment evidence remain open. See the plan's decision record.
**Plan:** [Implementation](../plans/2026-12-14-ai-tool-runtime-01-compatibility.md).
**Depends on:** No earlier implementation stage.

## Problem and observed baseline

The workspace catalog currently uses AI SDK 6. Installed BlockNote XL AI 0.55.0 declares `ai ^6.0.5` and `@ai-sdk/react ^3.0.5`; the browser passes the same `Chat` to assistant orchestration and BlockNote. A major-version split is therefore not an isolated backend upgrade.

The AI package declares module type, but `apps/ai/rspack.config.ts` emits CommonJS entrypoints and externalizes AI dependencies as CommonJS. Package metadata alone cannot prove an ESM-only dependency starts in the production image.

Previously consulted SDK 7 migration and Workflow Nest documentation describe a different integration surface from the current build. Documentation availability is not proof of released compatible packages or working artifacts.

## Required outcome

Select and record exact compatible versions and a reproducible build/runtime path. Evaluate:

1. SDK 7 across server, assistant UI and supported BlockNote integration.
2. SDK 6 across those surfaces if a compatible Workflow path is verified.
3. Mixed majors only with a proven, application-owned serialization boundary: separate chat instances, no shared SDK objects, explicit message/tool/approval conversion and editor/browser regression proof.

Do not force compatibility with dependency overrides, `any`, private BlockNote imports or copied executors.

## Proof surface

- Provider streaming, server tools, native approval states and UI approval response on the selected SDK.
- Real BlockNote bridge: open target, await synchronization, apply operations, stop, Accept, Discard and separate Commit.
- Workflow compile/start/step/wait/resume/stream/cancel/restart using a self-hosted World.
- Nest integration with Nx/Rspack, production artifact startup, explicit migrations and graceful shutdown.
- Private runtime callback routes under the real prefix/gateway configuration; no public resume token endpoint.
- Serializable workflow/step boundaries. Steps cannot assume application Nest dependency injection, request context or logger availability.

## Non-goals

No new product tool, production cutover, account policy change, or automatic infrastructure migration. A temporary proof is not the production architecture.

## Decision artifact

Record exact package versions, package tags, Node/build requirements, tested commands/artifacts, failure cases and chosen fallback in the implementation plan's decision section. Link raw evidence under `tmp/ai/compatibility/`; summarize durable findings in the plan so temporary artifacts are not the only record.

Evaluate self-hosted World suitability rather than assuming a reference implementation meets production security or scale requirements. Workflow persistence can include sensitive arguments/results/streams; define encryption, access and retention obligations.

## Acceptance / exit

One candidate passes editor, approval, built-server and durable-runtime proofs. Remaining uncertainty is explicit. If no candidate passes, stop SDK/Workflow implementation and request a decision; do not silently omit either approval or Workflow from the overall scope.

## Research references

- [SDK 7 migration](https://ai-sdk.dev/docs/migration-guides/migration-guide-7-0)
- [Tool approvals](https://ai-sdk.dev/docs/agents/tool-approvals)
- [Human-in-the-loop UI](https://ai-sdk.dev/cookbook/next/human-in-the-loop)
- [Workflow Nest integration](https://workflow-sdk.dev/docs/getting-started/nestjs)
- [Postgres World](https://workflow-sdk.dev/worlds/postgres)
- [Agent cancellation](https://workflow-sdk.dev/cookbook/agent-patterns/agent-cancellation)

Recheck documentation against the exact selected versions before coding; names from current docs are not a pinned API contract.
