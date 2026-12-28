# Manual bootstrap jobs

These Jobs are not part of a Flux Kustomization. Run them deliberately with
`kubectl create -f <file>` and record the generated Job name. Wait with
`kubectl -n notopia wait --for=condition=complete job/<name> --timeout=10m`;
inspect Job status and logs on failure. Never put credentials in Job manifests
or command arguments.

## Search

`search-worker-seed.job.yaml` uses the worker image tag and the
`search-worker` Secret. Its pinned `dev-2612.28.0309` image contains the native
ESM entrypoints, so the Job runs `node seed.mjs` like the chart seed hook.
Meilisearch must be ready before running it. Its UID
must match the note service configuration. The seed creates the notes index,
settings, and a search key; it does not backfill existing notes. The Helm chart
also runs its own seed hook. Verify the key's scope and expiry before storing
it in the note Secret. The initial, manually applied `search-bootstrap` Job created
the index and key but failed while shutting down telemetry. The stale failed Job
was deleted; the chart's `search-worker-seed` hook has since completed successfully.

## Authorization

For the first upgrade from the legacy chart, verify that
`authorization-seed.job.yaml` and the intended release use the **same image**
and database, then follow the exclusive procedure in
[`authorization/README.md`](../../../charts/authorization/README.md). Stop
existing pods and concurrent seeders, block traffic, and prevent recreation.
Wait for the Job to succeed before resuming the release. Later upgrades using
the new chart seed at startup. A legacy rollback requires its legacy image and
`seed` command, not the `seed-atomic` command in this Job.

## Billing

Billing's chart runs a pre-install/pre-upgrade seed hook using `./billing seed`;
it requires the matching image, CNPG database Secret, billing Secret, and
Valkey credentials. No independent manual billing Job has been validated or
required yet. Inspect the hook and its result rather than running a second
seeder blindly.
