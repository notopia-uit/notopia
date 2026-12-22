# Manual bootstrap jobs

These Jobs are not part of a Flux Kustomization. Run them deliberately with
`kubectl create -f <file>` and record the generated Job name. Wait with
`kubectl -n notopia wait --for=condition=complete job/<name> --timeout=10m`;
inspect Job status and logs on failure. Never put credentials in Job manifests
or command arguments.

## Search

`search-worker-seed.job.yaml` uses the worker image tag and the
`search-worker` Secret. Meilisearch must be ready before running it. Its UID
must match the note service configuration. The seed creates the notes index,
settings, and a search key; it does not backfill existing notes. The Helm chart
also runs its own seed hook. Verify the key's scope and expiry before storing
it in the note Secret. The initial, manually applied `search-bootstrap` Job created
the index and key but failed while shutting down telemetry. The stale failed Job
was deleted; the chart's `search-worker-seed` hook has since completed successfully.

## Authorization

`authorization-seed.job.yaml` completed for the initial deployment. Before each
install, upgrade, or rollback, verify that the job and intended release use the
**same image** and configuration, and follow
the exclusive external seeding procedure in
[`authorization/README.md`](../../../charts/authorization/README.md).
Stop existing authorization pods and concurrent seeders, block traffic, and
prevent recreation where required. Wait for the Job to succeed before resuming
the release. The chart's seed hook does not replace this external seed.

## Billing

Billing's chart runs a pre-install/pre-upgrade seed hook using `./billing seed`;
it requires the matching image, CNPG database Secret, billing Secret, and
Valkey credentials. No independent manual billing Job has been validated or
required yet. Inspect the hook and its result rather than running a second
seeder blindly.
