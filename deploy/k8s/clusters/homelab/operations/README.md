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

## Fixtures

Fixtures are development-only fake data and are not part of Flux. Seeds above
must already be present; the fixture script does not run them.

Run from the repository root after checking the live cluster context:

```sh
deploy/k8s/clusters/homelab/operations/fixtures.sh all
```

The script port-forwards CNPG and Meilisearch through `kubectl`, reads
credentials from the existing Secrets without printing them, and runs the
repository's local fixture runners: note SQL, document TypeORM fixtures,
Meilisearch documents through `search-worker:fixtures`, billing fixtures, and
the homelab authorization memberships. It uses the checked-in generated fixture
data instead of regenerating it from the submodule. Note fixtures load only
`fixtures.gen.sql` (the Notopia workspace 110 tree); the local-only workspaces
111/112 in `fixtures.sql` conflict with the homelab's existing `kevinnitro`
workspace slug and are omitted.

`fixtures.sh note|document|search|billing|authorization` runs one target.
Authorization fixture data is applied only with the authorization Deployment
scaled to zero because its running serve process holds the policy guard; the
script restores the Deployment and waits for readiness. This causes a brief
authorization outage. The homelab fixture memberships are in
`fixtures-authorization.sql`: users 26 (`nguyen NTG`) and 7
(`Kevin Nitro`) are added as owners to fixture workspace
`00000000-0000-4000-8000-000000000110`. Local development fixture IDs 110-112
are intentionally not loaded because those users do not exist in the homelab
Authentik.

The billing fixture creates fake Stripe customer and payment IDs, not Stripe
objects. Do not run it when working Stripe billing is required. If the workspace
has no current subscription, `fixtures.sh all` can recreate that fake billing
state; run the individual non-billing targets instead.
