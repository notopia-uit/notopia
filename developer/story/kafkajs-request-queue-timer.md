---
url: /notopia/developer/story/kafkajs-request-queue-timer.md
---

# KafkaJS request queue busy-loops with a 1ms timer

## Summary

All three NestJS Node services (`document`, `ai`, `search-worker`) logged this once on startup:

```text
TimeoutNegativeWarning: -1798427887092 is a negative number.
Timeout duration was set to 1.
```

The warning was not cosmetic. It came from KafkaJS and left a **permanent 1ms self-rescheduling
timer loop** in every Kafka request queue. That burned roughly 35ms CPU/sec per queue on an
otherwise idle service.

## Root cause

`kafkajs@2.2.4` (`src/network/requestQueue/index.js`):

```js
// constructor
this.throttledUntil = -1

scheduleCheckPendingRequests() {
  let scheduleAt = this.throttledUntil - Date.now()
  if (!this.throttleCheckTimeoutId) {
    if (this.pending.length > 0) {
      scheduleAt = scheduleAt > 0 ? scheduleAt : CHECK_PENDING_REQUESTS_INTERVAL
    }
    this.throttleCheckTimeoutId = setTimeout(() => {
      this.throttleCheckTimeoutId = null
      this.checkPendingRequests()
    }, scheduleAt)
  }
}
```

When the queue is empty and not throttled:

1. `scheduleAt` is `-1 - Date.now()`, a large negative number.
2. Node clamps the negative timeout to **1ms** and emits `TimeoutNegativeWarning` (once per process).
3. The callback clears `throttleCheckTimeoutId` and calls `checkPendingRequests()`.
4. `checkPendingRequests()` always calls `scheduleCheckPendingRequests()`, even with zero pending
   requests, scheduling the same 1ms timer again.

This only starts after a Kafka request succeeds, because `fulfillRequest()` calls
`checkPendingRequests()`. That is why local smoke tests that fail to connect to Kafka
(`ECONNREFUSED`) do not show the warning, while pods talking to Redpanda do.

Node emits the warning only once per process, so startup logs made it look like a one-time quirk.

## Impact

Measured with one `RequestQueue` instance from the patched vs unpatched package:

```text
before: cpu ms over 1s: 35.0
after:  cpu ms over 1s: 1.0
```

Each service has multiple Kafka queues (producer/consumer/admin connections), explaining the
observed steady 35–45m CPU (≈3.5–4.5% of a core) while idle.

Reproduction without Kafka:

```bash
node -e '
const RequestQueue = require("./apps/search-worker/node_modules/kafkajs/src/network/requestQueue/index.js");
const q = new RequestQueue({
  requestTimeout: 30000,
  enforceRequestTimeout: false,
  clientId: "t",
  broker: "b",
  logger: { debug() {}, warn() {}, error() {} },
});
q.checkPendingRequests();
const start = process.cpuUsage();
setTimeout(() => {
  const u = process.cpuUsage(start);
  console.log("cpu ms over 1s:", (u.user + u.system) / 1000);
  process.exit(0);
}, 1000);
'
```

## Fix

A pnpm patch is applied to `kafkajs@2.2.4`:

* Patch: `patches/kafkajs@2.2.4.patch`
* Config: `patchedDependencies` in `pnpm-workspace.yaml`

```diff
       if (this.pending.length > 0) {
         scheduleAt = scheduleAt > 0 ? scheduleAt : CHECK_PENDING_REQUESTS_INTERVAL
+      } else if (scheduleAt <= 0) {
+        return
       }
```

When the queue is empty and the throttle has expired there is nothing to check, so no timer is
scheduled. Pending requests still retry on the normal 10ms interval, and an active throttle still
schedules a check for when it expires.

## Follow-up

`kafkajs@2.2.4` is the latest published version. Re-check upstream releases when upgrading; if the
fix lands upstream, remove the patch, the `patchedDependencies` entry, and this story.
