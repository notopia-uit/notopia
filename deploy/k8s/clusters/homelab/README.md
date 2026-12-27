# Homelab infrastructure provisioning

## Consolidated databases

The shared cluster is `cnpg-notopia`, with separate CNPG-managed roles and `Database`
resources for note, billing, authorization, document and AI, plus the shared
`valkey` release with per-service ACL users (note, billing, AI, document,
search-worker and admin). Credentials are SOPS-encrypted under `infra/secrets/`.
The former per-service CNPG clusters and Valkey releases are no longer declared.
The former PostgreSQL PVs were set to `Retain` before retirement; they contain
stale pre-cutover data and require manual recovery. After the new databases
accept writes, rollback requires a fresh reverse migration.

The shared Valkey initially started empty by operator decision. This reset AI usage,
throttling and continuation state and can discard pending workspace-event
stream entries. Encrypted pre-cutover PostgreSQL dumps and Valkey snapshots are
stored locally under `tmp/homelab/`; they are not an ongoing backup system.
Neither the shared CNPG cluster nor the shared Valkey has an ongoing backup
configured.
Authorization's suspended HelmRelease still has its old database reference in
its last Helm manifest; the live deployment was patched to use the shared cluster.
Do not resume or roll it back without the supervised authorization upgrade and
external seed procedure using the current values.

Manual bootstrap Job specifications and operational instructions are in
[`operations/README.md`](./operations/README.md).

This is an operator runbook. As of the initial bootstrap, the Receiver, infra
and apps Kustomizations are enabled; Meilisearch, the shared CNPG cluster and
its per-service databases, authorization, search-worker, billing, note, document
and AI are running. The authorization and worker external seeds and
chart seed hooks completed. Authorization's HelmRelease is suspended after
installation to prevent unattended upgrades; suspension does not stop its pods.
The shared Valkey is enabled with per-service ACL users. Web and the API have separate routes on the shared gateway. Check live
status before operating; Git and cluster state can change.

For this homelab, the operator has deferred end-to-end feature verification and
backup and restore setup. These are not deployment tasks currently requested;
application behavior remains unverified and data can be lost without backups.
The API identity-header boundary remains required before exposing the edge.

Git-backed application and edge charts use Flux's `Revision` reconciliation strategy.
New source revisions can update chart artifacts without a chart version bump, including
when the commit changes unrelated files.

Do not resume a release until its encrypted Secret is provisioned, committed,
included in `infra/secrets/kustomization.yaml`, and Flux has the matching age
private key. Application releases that depend on missing credentials must also
remain suspended.
Do not expose the edge until the independent identity-header boundary checks in
`deploy/k8s/AGENTS.md` have passed.

The note and billing HTTP ports trust gateway identity headers. Their homelab
`identity-http-deny.yaml` policies deny those ports to every principal except
the edge service account; gRPC and health ports are unaffected. On initial
verification, a forged billing admin request from the document workload returned
200 before these policies and was denied after them; billing's health port
remained reachable. Recheck enforcement and legitimate service calls after
policy, service-account, port, or mesh changes. These policies do not secure the
front gateway or establish the complete edge boundary.

### API edge identity boundary

The homelab edge manifests route API requests from the shared gateway to
`notopia-edge-proxy`. The proxy removes all five client-supplied identity
headers, then uses mutual TLS to connect to the private Istio edge on port 8443. Only the proxy mounts the client private key. The edge verifies it
against a dedicated cert-manager CA; the proxy verifies the edge server name
against the same CA. Istio verifies the Authentik JWT and populates identity
headers after the TLS handshake. The edge-to-app hop still uses ambient Istio
service identities. The edge NetworkPolicy limits network reachability to the
proxy Pods; the client certificate is the authentication control.

Keep certificate issuance, access to the CA and client Secrets, and mutation
of routes, Pods, service accounts, gateways, and policies restricted to trusted
operators and controllers. Do not grant other namespaces access to the edge
or proxy Services via a `ReferenceGrant`. cert-manager renews the leaf
certificates; NGINX reloads the client certificate from the mounted Secret
when its cache expires. Plan a coordinated CA rotation and proxy restart
before replacing the trust root.

In December 2026, an isolated test on the homelab cluster returned HTTP 200
through an isolated front gateway and the proxy to an ambient backend that
allowed only the edge principal. A direct connection without a client
certificate was rejected during TLS, and a separate front route without access
to the client certificate failed to reach the edge.
With the rendered edge policies and a test signing key, the proxy removed
identity headers for anonymous requests, a token with missing claims populated
only the subject header, and the admin path denied the ordinary token and
accepted the admin token. A second isolated run used real Authentik access
tokens: both accounts got HTTP 200 on the protected route; the ordinary
account got 403 on the admin route and the `notopia-admins` member got 200.
The production Authentik callback is
`https://notopia.kevinnitro.id.vn/api/auth/callback/authentik`.

Earlier tests found label-based NetworkPolicy insufficient, and enrolling the
managed gateways in ambient mode caused the intended path to fail with nested
HBONE connections. The private HTTPS listener does not rely on either behavior
to authenticate the proxy.

## Application release prerequisites

AI and its `ai` Secret are provisioned. For future deployments, verify the
provider credential and model, and the Redis URL credentials for the shared
Valkey's AI ACL user at `valkey:6379` (properly URL-encoded); its username and
password must match the Valkey ACL user Secret. The AI
Meilisearch key must have the required note search/read permissions. Configure
the model base URL and model in `apps/ai/values.yaml` and verify the chosen model
is available to the provider account. Do not use local development credentials.
The AI Meilisearch key is scoped to search and document reads on the notes index,
not the master key. Add other SOPS-encrypted Secrets to
`infra/secrets/kustomization.yaml` only after replacing every placeholder.

AI usage, throttling and continuation accounting live in the shared Valkey,
which is configured with no eviction and AOF persistence but has no backup:
loss of its state can lose usage history. Shared conversations also require the
`ai` database on `cnpg-notopia` and the Kafka workspace-deletion
consumer. The AI values reference the SOPS-managed
`cnpg-notopia-ai-credentials` Secret; no database password is copied into
application Secrets. Use the stable `ai-workspace-cleanup` group for replicas
sharing this database.

The AI chart now runs `node migrate.cjs` as one pre-install/pre-upgrade Job. Ensure the
`ai` database and its `cnpg-notopia-ai-credentials` Secret exist before
releasing AI, and verify the selected immutable image actually
contains the new migration entrypoint and production dependencies. Existing image pins are
not automatically verified by this source change. Serialize releases; the hook is not a
cross-release lock and schema changes must remain compatible with old replicas during upgrade.
Helm rollback does not revert migrations. Do not publish/reconcile these changes merely to
test them against an existing database.
Its route request timeout is 150 seconds for the default 120-second AI deadline;
increase it if the application timeout increases. Verify all front gateway and
upstream request and idle timeouts and incremental SSE delivery in a
representative cluster. Helm rendering alone does not verify streaming.

Empty `image.tag` values are not deployable image selections:
the chart falls back to its default app version, which has not been verified.
Publish or independently verify an immutable image for each service and set its
tag before resuming that release. Verify image access and migration compatibility.
Before releasing each service, validate its image and migration or seed hooks with
the configured UID, GID, filesystem mode, writable paths, and startup dependencies.
The homelab selects service images by tag; validate each image separately.
Before changing authorization's image, perform its exclusive upgrade procedure.
Changing an image behind an existing tag does not automatically restart running pods,
and `IfNotPresent` can reuse a cached image. Prefer a new tag for each release.

Anonymous GHCR inspection found `2603.07.1311` for web, note, and document,
but those images were built from revision `5e62e887` before the current chart
contracts. In particular that revision's note executable does not implement the
chart's migration command, and its document image does not contain the current
migration entrypoint. Do not use those old images merely because their tags
exist. Publish current compatible images or verify registry access and
compatibility before setting each remaining release's image.

The Kafka broker is `redpanda.redpanda.svc.cluster.local:9093`, derived by
rendering the homelab's pinned Redpanda chart 26.2.5 with its checked-in values.
The rendered headless Service and internal broker listener use that port. This
is not a live-cluster check: verify the deployed Service, advertised listeners,
connectivity, and configuration drift before resuming any Kafka client.
Also verify the Istio-generated `default-istio` and `notopia-edge-istio` service
account names, ambient enrollment and mTLS, Valkey and Meilisearch service names,
and service-to-service health checks against the actual deployment.

Set the Authentik client ID, service-account user IDs, RustFS endpoint, region
and bucket, and other production settings from the provisioned systems. Include
the note Authentik token in its Secret. Use the exact environment names from the
services, not local development credentials. Document's database fields are
provided from the CNPG Secret, and document must remain at one replica.

Before enabling the edge, check the `notopia-web` provider's OpenID discovery
document and confirm that its `issuer` exactly matches `istio.jwt.issuer` in
`edge/values.yaml`. Authentik's issuer mode determines the value; update the
configuration if needed and verify authenticated requests at runtime.

Authorization requires external policy seeding from the same image before every
install, upgrade, and rollback; follow `charts/authorization/README.md`.
Authorization upgrades are blocked until the controls in
[`Authorization upgrade and recovery`](#authorization-upgrade-and-recovery)
are verified; ordinary automatic remediation is incompatible with its policy seed.
Do not set `security.externalBoundaryAcknowledged` until the independent edge
boundary has been implemented and verified as described in the edge chart README.
Suspending a HelmRelease does not remove an already deployed release.

For search-key bootstrap, provision and resume Meilisearch and its credentials,
then configure and resume search-worker independently of note. Once its seed
has succeeded, provision note's search key and other prerequisites before
resuming note. Do not make the worker depend on note readiness. Flux app
reconciliation must not wait for all releases before the worker can run.

## Secrets

The Secret manifests in `infra/secrets/` are SOPS-encrypted. Encryption does not
prove that values are valid or appropriately scoped: verify each credential and
replace placeholders before including its Secret or enabling a dependent release.

Keep the existing centralized layout: application and infrastructure Secrets
remain together. The Meilisearch, search-worker, note, billing, document, AI,
web and the per-service Valkey ACL user Secrets are included; add other Secrets
only when ready. Applications read database connection fields from the SOPS-managed
CNPG role Secrets.

Before enabling additional releases,
provision real credentials through the relevant provider or a secure local
process, replace every placeholder, encrypt with the root `.sops.yaml` rule,
and verify decryption. Never put real production plaintext in Git, shell history,
command-line arguments, or unprotected temporary files.

### Provisioning with Neovim

For each Notopia Secret, open its existing file from the repository root
(example for the shared Valkey's note ACL user):

```sh
nvim deploy/k8s/clusters/homelab/infra/secrets/valkey-credentials-note.secret.sops.yaml
```

1. Enable and trust this repository's `.nvim.lua` in Neovim. It uses the age
   identity at `~/projects/homelab/secret/age.agekey`; verify that identity
   matches the recipient in `.sops.yaml` before editing.
   Use a trusted machine and terminal; disable terminal recording, clipboard
   managers and other capture, and protect against memory/swap exposure. Do not
   write, autosave, or copy a plaintext file at any point.
2. Use `\d` to decrypt the encrypted file in the buffer. Replace development defaults
   and every placeholder in `stringData`
   with the actual credential as a YAML string, using proper quoting. The
   worker's key is the Meilisearch master
   key; note's search key is obtained only after the worker seed succeeds as
   described below. Provision note's Secret only when both values are ready.
3. Run `:write`. The repository's Neovim configuration encrypts the buffer before
   writing this matching filename; if encryption fails it must not write the file.
   Use `\e` to replace the plaintext buffer with the encrypted version, or `\d`
   to decrypt an existing encrypted file in the buffer. Check the on-disk file
   contains SOPS metadata and `ENC[...]` values under `stringData` and that its
   recipient matches `.sops.yaml`. Verify decryption with the actual Flux identity
   without printing plaintext; structural checks alone are insufficient. Never
   write the plaintext buffer to a different filename or expose it to untrusted
   editor plugins, clipboard managers, or language servers.
4. Confirm all placeholders are replaced without disclosing values, review and
   commit only the encrypted file, then add its filename under `resources` in
   `infra/secrets/kustomization.yaml`. Keep affected releases suspended until
   their credentials and all other prerequisites are ready.

For the Receiver, the encrypted `receiver.secret.sops.yaml` in this repository is
an unused placeholder, not a resource for this repository's infra Kustomization.
The active `notopia-webhook-token` Secret is managed **in the homelab repository**.
Use its destination path, SOPS creation rule and Flux recipient when rotating it.
The Notopia Neovim shortcuts
above do not apply to that repository. Add the resulting encrypted file to that
repository's webhook kustomization, not this one. Do not assume this repository's
SOPS rule or recipient applies to the other repository.

| Secret                                                                                                                                                                          | Required contents / source                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `valkey-users`                                                                                                                                                                  | The shared `valkey` release's ACL Secret: one password key per ACL user (`default`, `note`, `billing`, `ai`, `document`, `search-worker`, `admin`). |
| `valkey-credentials-note`, `valkey-credentials-billing`, `valkey-credentials-document`, `valkey-credentials-ai`, `valkey-credentials-search-worker`, `valkey-credentials-admin` | Per-service ACL credentials: `username` and `password`; connection fields vary by consumer.                                                         |
| `meilisearch`                                                                                                                                                                   | `MEILI_MASTER_KEY`, a production master key.                                                                                                        |
| `search-worker`                                                                                                                                                                 | `NOTOPIA_SEARCH_WORKER_MEILI_API_KEY`: the same Meilisearch master key.                                                                             |
| `note`                                                                                                                                                                          | `NOTOPIA_NOTE_MEILISEARCH_API_KEY`: worker-seeded search key; `NOTOPIA_NOTE_AUTHENTIK_TOKEN`: least-privilege Authentik API token.                  |
| `billing`                                                                                                                                                                       | `NOTOPIA_BILLING_STRIPE_SECRET_KEY`: Stripe API secret; `NOTOPIA_BILLING_STRIPE_WEBHOOK_SECRET`: signing secret for the configured endpoint.        |
| `document`                                                                                                                                                                      | `NOTOPIA_DOCUMENT_S3_ACCESS_KEY_ID` and `NOTOPIA_DOCUMENT_S3_SECRET_ACCESS_KEY`: RustFS credentials scoped to the document bucket.                  |
| `web`                                                                                                                                                                           | `BETTER_AUTH_SECRET`: independently generated secret; `AUTHENTIK_CLIENT_SECRET`: confidential provider secret.                                      |

The Secret keys above are passed through `envFrom`, except the explicit Valkey
and Meilisearch chart references. CNPG supplies database credentials separately.
Set nonsecret `AUTHENTIK_CLIENT_ID` to the actual provider client ID in web
values; set `NOTOPIA_DOCUMENT_S3_ENDPOINT`, `NOTOPIA_DOCUMENT_S3_REGION`, and
`NOTOPIA_DOCUMENT_S3_BUCKET_NAME` in document values from the provisioned RustFS
service. Configure the actual Authentik user IDs as
`NOTOPIA_NOTE_IDENTITY_SERVICE_ACCOUNT_USER_ID`,
`NOTOPIA_DOCUMENT_IDENTITY_SERVICE_ACCOUNT_USER_ID`, and
`NOTOPIA_BILLING_IDENTITY_SERVICE_ACCOUNT_USER_ID` in their respective values.
Confirm current service configuration before provisioning. Sources:
`internal/note/config/config.go`, `pkg/common/config/authentik.go`,
`pkg/common/config/meilisearch.go`, `internal/billing/config/config.go`,
`apps/document/src/config/env.validation.ts`, `apps/search-worker/seed/seed.ts`,
and `apps/web/lib/auth.ts`.

Provision Authentik application/provider `notopia-web`
as confidential, with callback `https://notopia.${PUBLIC_DOMAIN}/api/auth/callback/authentik`,
the `notopia` scope mapping, `notopia-admins` group, and cron service accounts.
Web's `AUTHENTIK_SCOPES` is space-separated and includes `offline_access` to request
a refresh token. Verify Authentik grants it and issues a refresh token; changing
requested scopes requires users to sign in again.
Provision the RustFS bucket and scoped key, and a Stripe webhook at
`https://notopia-api.${PUBLIC_DOMAIN}/billing/webhooks/stripe`.

After Meilisearch is provisioned and the search worker's seed has created the
configured search key UID, retrieve that key over authenticated HTTPS from
`/keys/<uid>` using the master key, store it in the `note` Secret, and only then
resume note. Never expose the master key to browsers. Tenant tokens authorize the
public search route; CORS is not an authorization control.

SOPS-managed `cnpg-notopia-<service>-credentials` Secrets provide each role on the shared
cluster. Wire the `uri` key to the
Go charts' `database.urlSecret`. For document, map `host`, `port`, `username`,
`password`, and `dbname` to its discrete database environment variables. The
shared single-instance cluster has no backup configured; provision backups before
relying on its data.

The route uses the homelab's Gateway API CORS filter for the deployed web origin
and the local gateway origin `https://notopia.${LOCAL_DOMAIN}`. Confirm the
installed Gateway API CRDs and Istio implementation support this filter and
enforce both origins before exposing search. CORS only controls browsers.

The API boundary proxy handles browser CORS preflights before Istio authentication,
and allows the public and local web origins. Other requests still pass through
Istio authorization. After rollout, verify OPTIONS and authenticated requests from
both web origins and confirm an untrusted origin receives no allow-origin header.

## Coordinated secret rotation

Updating a stable Secret reference does not restart pods or refresh environment
variables. Use a supervised maintenance window, inventory actual Secret consumers
(including Jobs and any external clients), and confirm the deployed chart versions,
workload names, replicas, health, backups, provider rotation and rollback behavior.
Keep releases suspended unless explicitly authorized otherwise. Never trigger an
unattended Helm upgrade or migration to refresh a Secret: changing values or resuming
Flux can invoke hooks. Authorization's database Secret is no exception; follow
[Authorization upgrade and recovery](#authorization-upgrade-and-recovery) for any
install, upgrade or rollback, and do not run migration or policy seeding merely to
restart pods. Coordinate CNPG database password changes with the database itself,
not just its Kubernetes Secret.

1. Where supported, create overlapping credentials and retain the previous usable
   credential securely. If overlap is impossible, plan downtime, block affected
   traffic and pause producers/consumers as needed; do not assume a rolling restart
   can keep mismatched credentials working. Prepare and verify an encrypted Git
   rollback and provider-side recovery without disclosing values. Account for
   Better Auth session invalidation, Stripe webhook delivery/retries, and pending
   work. For Valkey, verify the pinned chart's ACL Secret reload behavior and
   persistent data recovery; do not assume an updated Secret changes a running
   server's ACL. For Meilisearch, verify master-key and derived-key behavior with
   the deployed version and preserve an index backup.
2. For Meilisearch credential changes, stop the search-worker and prevent its
   controller from restarting it; verify that no worker remains consuming events.
   Keep it stopped throughout the server rotation. Suspending a HelmRelease does
   not stop existing pods; prevent unrelated Helm actions and verify none is in flight.
3. Update provider and encrypted Secrets in the coordinated order supported by each
   provider, reconcile only the Secret resources, and verify the intended Secret
   versions reached the cluster without printing values. Do not revoke old credentials.
4. Restart affected servers before their clients. For `meilisearch` and the
   shared `valkey` release, inspect
   each installed release's `helm get manifest <release> -n notopia` and live
   workload to identify its exact Deployment or StatefulSet name, controller,
   replica count and Secret mounts; chart versions can differ. After confirming
   the supported reload/rotation procedure, use `kubectl -n notopia rollout
   restart <deployment-or-statefulset>/<actual-name>` followed by `kubectl -n
   notopia rollout status <deployment-or-statefulset>/<actual-name> --timeout=10m`.
   Do not guess selectors or restart all workloads. The shared Valkey serves
   every service through per-service ACL users, so restarting its server affects
   note, billing, document, AI and search-worker at once; verify each consumer's
   replacement credential before rotating, and inventory any separately
   configured consumers. For Meilisearch coordinate
   the server and search-worker master key as described above. Confirm Meilisearch
   accepts the new worker credential with an authenticated request before restoring
   the worker's previous replica count; health alone does not verify the key. If
   authentication fails, keep the worker stopped and recover before resuming.
   Retrieve the search key securely, update note's Secret and verify tenant tokens
   and browser search. Determine whether seeding is needed from the deployed version;
   do not blindly rerun a Helm release or its hooks.

   Once their servers and credentials are ready, restart the affected application
   Deployments: `web`, `note`, `billing`, `document`, `search-worker`, or
   `authorization` in `notopia`. Confirm the live name and operation, then run
   `kubectl -n notopia rollout restart deployment/<name>` and `kubectl -n notopia
   rollout status deployment/<name> --timeout=10m`. These commands restart pods,
   not Helm hooks; for authorization confirm no Helm action or seeding is in
   progress and preserve its existing image and policy. Restart only after database
   credentials are valid. Do not scale document above one replica. Completed Jobs
   retain old environments; ensure future Jobs use the current Secret without
   rerunning migrations as a test.

5. Verify replacement pods, readiness, authenticated functionality and provider
   logs without revealing credentials; confirm every consumer and newly created
   Job has switched. Only then revoke old credentials. If any restart, health or
   functional check fails, stop the sequence and keep traffic blocked as needed.
   Restore the previous provider credentials and encrypted Secret where supported,
   reconcile the Secret and restart affected workloads again, checking compatibility
   and data recovery first. If reversal is unsupported, remain in maintenance and
   use the provider's documented recovery; Helm rollback does not restore external
   credentials or data. Escalate rather than revoking a still-needed credential.

## Ordered initial bootstrap

All paths below are relative to this repository unless identified as homelab.
Stop at any failed gate; do not expose an incomplete deployment.

1. **Plan and protect existing data.** Inventory existing databases, Valkey,
   Meilisearch, buckets, Kafka offsets and releases before changing them. CNPG
   `initdb` creates new databases; it does not migrate existing data. Arrange
   tested backups and an explicit restore/migration plan, migration compatibility
   and maintenance windows; do not overwrite existing volumes or assume a Helm
   rollback reverses schema changes. The shared CNPG cluster and shared Valkey
   have no configured backups. Validate image pull access and immutable, chart-compatible
   images for every release; empty tags are not verified versions.
2. **Verify the platform.** Confirm the Flux source, `sops-age` decryption,
   `clustersetting` substitutions, Gateway API CORS support, DNS, TLS, storage,
   CNPG, Istio service accounts, ambient enrollment and mTLS. The homelab
   namespace is labeled for ambient enrollment. A separate test namespace
   demonstrated strict mTLS and allowed/denied service-account policy behavior;
   repeat applicable checks after platform changes and verify actual workloads.
   Verify the checked-in Redpanda address,
   advertised listeners and network access against the live deployment. Confirm
   the webhook path routing and existing shared gateway applications. Do not
   assume local identities or service account names are production identities.
3. **Provision identities and secrets.** Configure Authentik's confidential
   `notopia-web` provider and callback, attach the `notopia` scope mapping from the
   design's referenced identity contract, create `notopia-admins`, and provision
   distinct cron service-account users. Configure their actual user IDs and a
   least-privilege Authentik API token for note; never substitute a human or local
   development identity. Provision the RustFS bucket and scoped credentials,
   Stripe secret and signing secret, and a unique Better Auth secret. Populate
   the nonsecret values and encrypted Secrets described above. For search-worker
   use `NOTOPIA_SEARCH_WORKER_MEILI_API_KEY` with the Meilisearch master key;
   note eventually needs `NOTOPIA_NOTE_MEILISEARCH_API_KEY` and its Authentik
   token. Check the current service configuration for every other exact key.
   Commit only encrypted Secrets and their kustomization entries; confirm Flux can
   decrypt them without printing values. Use provider-supported rotation and
   revoke superseded credentials only after all consumers have switched.
4. **Stage Flux in Git.** The current bootstrap has infra and apps enabled,
   infra `wait: false`, and apps depending on infra but not edge. These are
   temporary staging changes: suspended HelmReleases can prevent a waiting
   Kustomization from becoming Ready. The edge Kustomization and HelmRelease
   remain suspended. This staging bypass is not approval to expose edge; restore
   apps' edge dependency and infra's original `wait: true` after the edge has
   been independently secured and is Ready. Confirm each stage's status rather
   than assuming suspended resources are healthy. Enable other app releases only
   after their own prerequisites have been verified.
5. **Start infrastructure and worker.** In this repository change the relevant
   infrastructure HelmRelease `spec.suspend` to `false` in Git after its Secret
   and prerequisites are ready. Reconcile source and infra and verify CNPG,
   Meilisearch, and the shared Valkey are healthy. Then set a verified
   worker image tag, change `apps/search-worker/helmrelease.yaml` to
   `spec.suspend: false`, commit and reconcile apps. The worker's seed hook must
   complete independently of note. Both worker and note currently use UID
   `00000000-0000-4000-8000-000000000001`; confirm they still match. The seed
   creates a `notes`-only search key when absent and configures index settings;
   an existing key is reused without checking its permissions or expiry. The seed
   does not backfill existing data. Plan and verify a separate reindex if needed.
6. **Transfer the search key securely.** After the seed Job succeeds, use an
   authenticated, verified TLS connection to Meilisearch's `/keys/<uid>` API
   with the master key. Verify the key permits `search` on `notes` and has a
   suitable expiry; if not, provision a compatible key with the configured UID
   before continuing. Securely transfer the returned `key` into the note
   Secret's `NOTOPIA_NOTE_MEILISEARCH_API_KEY`. Use a secret manager or protected
   interactive tooling that does not expose credentials in command arguments,
   history, logs, terminal recording, or temporary files; do not print the
   response. Encrypt and commit the Secret and reconcile infra before note is
   resumed. The master key must never reach a browser. A master-key rotation can
   change derived keys: coordinate worker and Meilisearch credentials, retrieve
   the new search key, update note and verify tenant tokens before revocation.
7. **Seed authorization and start applications.** Before every authorization
   install, upgrade **and rollback**, follow
   [`authorization/README.md`](../../charts/authorization/README.md): run
   exactly one external `./authorization seed` using the same verified image,
   database and secrets as the intended deployment. For upgrades and rollbacks,
   block traffic, stop all authorization pods and prevent recreation and
   concurrent seeders; restore traffic only after replacement pods are healthy.
   The chart also runs a pre-install/pre-upgrade seed hook, but it does not replace
   the required external seed or protect against concurrent policy writers. Then
   resume authorization and each other
   app in Git only after its own secrets, image, dependencies and migrations are
   ready; keep document at one replica. Explicitly inspect migrate and seed Jobs.
8. **Secure edge, then restore the graph.** Independently implement and verify
   the non-bypassable identity-header boundary and adversarial tests in
   [`notopia-edge/README.md`](../../charts/notopia-edge/README.md). Only then set
   its acknowledgment value, resume the edge HelmRelease and its homelab
   Kustomization in Git, and reconcile. An acknowledgment is not a control.
   Restore apps' edge dependency and infra's original `wait: true` if changed;
   verify the full graph is Ready. Suspending or a failed upgrade does not remove
   or secure an existing release; do not rely on suspension as traffic control.

### Resume the current rollout in dependency order

Independent provisioning and checks may be batched or run concurrently; do not
unsuspend dependent releases before their prerequisites are verified.
`wait: false` means a Ready Flux
Kustomization does not prove that its suspended or failing HelmReleases are
healthy. For each release, inspect live state first, commit and reconcile the
intended changes, then check its HelmRelease, pods, relevant Jobs and service
connectivity. Stop on failure; investigate and recover before moving on. See
[`operations/README.md`](./operations/README.md) for manual seed Job instructions.

1. **Search:** Confirm Meilisearch and search-worker remain Ready and the worker
   seed hook completed. Check Redpanda connectivity and consumption. Verify the
   seeded search key's scope and expiry over authenticated, verified TLS and
   securely place the key in the note Secret alongside its Authentik token.
   Seed completion alone does not validate an existing key or backfill notes.
   During initial bootstrap the key was verified as `search`-only for `notes`,
   with no expiry, and stored in the encrypted note Secret. The Authentik token
   remains to be provisioned before that Secret is included in Flux.
2. **Authorization:** Verify its immutable image, database and the supervised
   upgrade controls below. Run the exclusive external seed using that same image
   and database, wait for success, then enable authorization alone. Inspect its
   chart seed Job and verify pods and policy before proceeding. If the controls
   cannot be verified, keep it suspended. The initial external seed and chart
   seed completed and its deployment became Ready; its HelmRelease is suspended
   again to require supervised upgrades.
3. **Note:** Verify the shared Valkey's note ACL user credential, then confirm
   note resolves and authenticates against it. Initial bootstrap verified an
   authenticated `PING`.
   Once authorization, the search key, Authentik
   settings, image and database are ready, enable note alone. Inspect migration
   Jobs, readiness and internal authorization/search connectivity.
4. **Document:** Provision and verify its RustFS bucket and scoped credentials,
   database and image. Confirm the shared Valkey document ACL user is actually
   configured as a dependency. Enable document alone, keep one
   replica, and inspect migrations, readiness and storage access.
5. **Billing:** Provision Stripe credentials and verify the shared Valkey's
   billing ACL user, then verify the billing image and database. Enable billing
   alone and inspect its migration and chart seed Jobs and readiness. Do not
   launch a second billing seeder without establishing that it is required.
   Initial bootstrap verified an authenticated Valkey `PING`; Stripe credentials
   and image compatibility still need verification.
6. **AI:** Verify the shared Valkey's AI ACL user and noeviction/AOF settings,
   appropriately scoped Meilisearch credentials, LLM credentials and working
   model configuration. Valkey state is persisted but not backed up; confirm
   what recovery is possible before enabling AI, then enable AI alone and check
   its dependencies and streaming as described above. Do not use the Meilisearch
   master key.
7. **Web and edge:** Verify the web image and Authentik configuration, reconcile
   the encrypted web Secret, then start web and verify its route through the
   shared gateway. Web can be reached independently of the API edge, but
   API-backed features require the edge. Keep edge suspended until its
   independent identity-header boundary and adversarial checks have passed;
   then follow step 8 above and verify login, routing and end-to-end behavior.

This is an operational order, not permission to bypass a service's prerequisites.
If a service is blocked, leave it suspended and proceed with another only when
its own dependencies are independently ready.

## GitHub Receiver

The homelab repository manages the encrypted `notopia-webhook-token` Secret in
`flux-system` and the enabled Receiver. A GitHub JSON webhook for `ping` and
`push` has been configured and both deliveries were verified during bootstrap.
When recreating or rotating it, use the same secret on both sides and verify
Flux can decrypt it.
After the Receiver becomes Ready, obtain its actual `.status.webhookPath` and
append it directly to `https://flux-webhook.${PUBLIC_DOMAIN}`. The status path
already starts with `/hook/`; **do not** prepend another `/hook/`. Verify a ping
and a push reach the Receiver and trigger the Notopia GitRepository reconcile.
Rotate the shared token on both sides in a coordinated window without exposing it.

## Authorization upgrade and recovery

The general plan calls for automatic rollback on a failed upgrade, but that can
restart the old image with the new image's policy before an operator can seed
the old policy. Authorization is therefore an explicit exception: its checked-in
HelmRelease has `upgrade.remediation.retries: 0` and
`upgrade.remediation.remediateLastFailure: false`. The `rollback` strategy
remains configured but no final-failure remediation is requested. Other releases
retain the planned automatic rollback. See the
[Flux HelmRelease failure handling documentation](https://fluxcd.io/flux/components/helm/helmreleases/#configuring-failure-handling).

**Do not permit unattended authorization upgrades.** Before initial install or
any later upgrade, verify the deployed helm-controller version honors these
settings, the live HelmRelease has observed them, and no other automation can
rollback, reinstall, change the chart or values, or restart authorization pods
during seeding and failure recovery. This has not been tested in the homelab.
If those controls cannot be verified, keep authorization suspended and do not
upgrade it. A false remediation setting alone does not enforce policy seeding,
stop running pods, or prevent new source revisions from triggering upgrades.

Use a supervised maintenance window for every desired change, including chart,
image, and values changes. First suspend the HelmRelease in Git and confirm the
live suspension has been observed and no Helm action is in flight; block traffic,
stop pods and prevent their recreation and concurrent seeders as required by the
authorization chart. Seed once with the target immutable image and database.
Only after success apply the reviewed desired revision and resume reconciliation
for that operation. Monitor the result; once stable, suspend the release again to
prevent unattended subsequent upgrades. Control other reconciler and autoscaler
activity throughout. Suspension is not a substitute for blocking traffic or
stopping workloads, and cannot cancel an already-running Helm action.

On failed upgrade, keep traffic blocked and stop any remaining target pods;
ensure no controller can recreate them. Do not force a Flux retry or run a Helm
rollback before seeding. With reconciliation suspended and no action in flight,
assess database migration compatibility and restore data if necessary; seed
exactly once using the chosen rollback image and matching database and secrets.
Only then use a reviewed, operator-controlled rollback/reconciliation to the
matching chart, image and values, verify the actual pods and policy, and restore
traffic. If Flux or Helm state prevents that sequence, remain stopped and resolve
it before proceeding. This is a proposed operational alternative, not a
live-validated rollback guarantee.

## Live verification

Record actual timestamps and results, without tokens or sensitive response bodies:

```sh
flux get kustomizations -n flux-system
flux get helmreleases -n notopia
kubectl -n notopia get jobs
```

Confirm all intended Notopia Kustomizations and HelmReleases are Ready and the
latest migrate and seed Jobs completed. Check public `/note/health/ready` is 200;
protected requests without a token and forged-group requests are 403. Verify a
valid non-admin receives 403 on a real billing admin endpoint and a valid admin
is allowed. Run the full edge adversarial suite, including all five spoofed
headers and bypass paths, before exposure. Verify web login, `wss` editing,
tenant-token search, webhook-triggered reconciliation, Tempo edge → note →
authorization and migrate Job spans, and unchanged Kite and Authentik operation.
The full edge and end-to-end checks remain pending; the successful bootstrap
checks above do not establish edge security or application readiness.

## Failure and rollback

Stop reconciliation or traffic as appropriate and investigate failed Jobs,
health, and logs without publishing secrets. Git-revert the affected desired
configuration and reconcile only after assessing the data impact; Helm rollback
cannot undo database or index migrations. Restore from tested backups if needed.
Authorization rollback requires the exclusive external seed procedure above using
the rollback image before pods restart. Restore staging dependencies and any
temporarily changed wait settings once safe; never remove the edge security gate.

## Local checks

Run `node --test deploy/k8s/clusters/homelab/*.test.ts`
from the repository root. The tests require installed dependencies, `helm`, `kubectl`, Git, and SOPS;
synthetic credentials are encrypted in memory for the validation tests. The
repository check examines Git-tracked and non-ignored untracked YAML and JSON
Kubernetes Secret documents, including `List` resources. Structural SOPS
checks do not decrypt or authenticate the MAC; operators must verify decryption
with the actual Flux identity before resuming releases.
