---
url: /notopia/services/ai/editor-troubleshooting.md
---
# BlockNote AI troubleshooting

## Empty or truncated edits

Output token limits are determined by the provider and model. If the editor reports that
AI ran out of output tokens, split a large edit into smaller requests. Reasoning models may
spend part or all of the available budget before sending document operations.

The editor requires document operations to change a note. A text-only reply or an empty
edit is reported as a failed edit instead of opening an empty review.

## Known issue: malformed streamed editor operations

On BlockNote `0.55.0`, a live run in the local editor using `openrouter/free` reproduced
the failure with a prompt for MoMo interview questions and a sorting table with LaTeX
Big O notation. The HTTP stream returned `200` and streamed reasoning. It then sent
`applyDocumentOperations` with `operations` as a **string**, while the tool schema
requires an **array of operation objects**. BlockNote reported:
`Invalid operation. The type property of an operation is required.`
No table or equation reached the renderer.

A separate, shorter request timed out before sending an edit. Neither attempt changed
the saved note.

The scripted browser test renders inline LaTeX in table cells when the same editor
receives a valid operation array, and opens review only after the stream closes. The
live failure therefore does not indicate a missing math block or an editor size limit.
The malformed tool call is still unresolved.

On BlockNote `0.59.0` with AI SDK 7, the scripted browser test renders a table with inline
LaTeX from an operation array and opens review after the stream finishes. Replaying the
string-shaped `operations` input still fails without changing the note.

A live comparison used the same representative MoMo prompt and tool schema on both stacks.
OpenCode Go `muse-ember-1.1` returned a valid operation array on both versions.
`openrouter/free` sent no edit in either run: the old stack hit the model's output limit
and the new stack timed out. The request body was identical across versions for each provider.

### Retest after upgrading BlockNote

1. Retry the MoMo interview prompt in the built-in editor AI.
2. In DevTools, check `/ai/editor/chat` for a `tool-input-available` event with an
   `operations` array.
3. Confirm that the table and inline equations render, and that Accept/Revert appears
   after the stream finishes.

If the model still sends a string, investigate tool-input validation separately from
equation rendering.
