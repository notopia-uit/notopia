# Homelab deployment

Deployment readiness and live verification are deferred by the user.
Use [README.md](./README.md) for provisioning, ordered bootstrap, authorization
seeding, security checks, and recovery procedures.

## Current state

- The shared `cnpg-notopia` cluster (per-service roles and `Database` resources)
  and the shared `valkey` release (per-service ACL users) serve all services.
  The former per-service CNPG clusters and Valkey releases are retired. Their
  PostgreSQL PVs were retained with stale pre-cutover data; there is no ongoing
  backup for the shared cluster or Valkey. Do not attempt to undo the
  consolidation or recover from those PVs without an explicit operator plan.
- Inspect actual release manifests: some now have `suspend: false`, including AI.
  Do not assume edits are inert when published to the GitOps repository. Do not resume,
  provision credentials, encrypt, publish images, or deploy without a new user request.
- `infra/secrets/*.secret.sops.yaml` are SOPS-encrypted; values still need
  verification against the provisioned providers, and Flux decryption must be
  verified with the actual identity before resuming dependent releases.
- Keep the centralized secret layout; do not partially move application Secrets.
- Leave CNPG-generated credentials and application Secret references unchanged.
- Local chart/render tests do not establish live deployment or security readiness.

## Deferred before deployment

- [ ] Provision credentials, replace development defaults and token/provider
  placeholders, and configure AI's LLM base URL and model.
- [ ] Verify Flux decryption of the encrypted Secrets, and include only ready
  Secrets in the appropriate Kustomization. Follow the README's separate
  external-homelab procedure for the Flux Receiver Secret.
- [ ] Configure document's `NOTOPIA_DOCUMENT_S3_ENDPOINT`,
  `NOTOPIA_DOCUMENT_S3_REGION`, and `NOTOPIA_DOCUMENT_S3_BUCKET_NAME`; verify bucket
  access and browser-reachable presigned upload/download URLs.
- [ ] Publish chart-compatible service images, set immutable tags, and verify the
  manual main-only release and deployment-tag update end to end.
- [ ] Implement and independently verify the edge identity-header boundary,
  Istio caller/port enforcement, and the README's other bootstrap gates.
- [ ] Verify AI streaming and timeouts through every gateway, shared Valkey
  persistence (no backup is configured), and restore on the intended cluster.
- [ ] Before publishing shared-session configuration, verify AI's image contains
  `migrate.mjs` and that the `ai` database and
  `cnpg-notopia-ai-credentials` Secret exist. The pre-install/pre-upgrade
  migration Job must finish before rollout; serialize releases sharing this database.
- [ ] Follow the README's external authorization seeding, migration, and ordered
  bootstrap procedures before deliberately resuming each ready release.

## Validation blockers

- The secret-validation suite passes with the encrypted Secrets; do not weaken
  the check, and rerun it whenever Secrets change.
- Earlier render-test results predate the database consolidation rename;
  rerun the full homelab suite
  (`node --test deploy/k8s/clusters/homelab/*.test.ts`) after the rename lands
  before reporting it as passing.
