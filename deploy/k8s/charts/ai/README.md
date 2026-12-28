# ai

## Requirements

| Repository | Name | Version |
|------------|------|---------|
| file://../notopia-common-chart | notopia-common-chart | 0.0.0 |

## Deployment safety

AI needs an AI-owned PostgreSQL database, Kafka connectivity for workspace-deletion events, and dedicated persistent standalone Redis 6.2+ with noeviction, AOF and backups. Supply `NOTOPIA_AI_DB_{HOST,PORT,USER,PASSWORD,NAME}`, `NOTOPIA_AI_REDIS_URL`, `NOTOPIA_AI_LLM_API_KEY` and `NOTOPIA_AI_MEILI_API_KEY` using existing Secrets. Configure `NOTOPIA_AI_KAFKA_BROKERS`, a stable `NOTOPIA_AI_KAFKA_GROUP_ID` shared by replicas using this database, the model base URL/model, gRPC and Meilisearch endpoints. Never use development credentials. There is no seed dependency.

## Migrations and recovery

Application pods start `node --experimental-loader=@opentelemetry/instrumentation/hook.mjs --import=./telemetry.mjs main.mjs` so telemetry loads before the application module graph. One `pre-install,pre-upgrade` Job runs `node migrate.mjs` from the same image before Helm updates application resources. Its dedicated hook ServiceAccount is created first. Database and referenced Secrets must already exist; ordinary release resources are not available during a first pre-install hook. The Job has no retries, a 300-second deadline, and is retained for diagnosis until the next hook creation. Application pods never migrate or synchronize the schema; changing replica count does not create additional migration Jobs.

The hook copies `NOTOPIA_AI_DB_*` environment entries and inherits `envFrom` sources, so use narrowly scoped database sources rather than a broad credential bundle. The migration runner is database-only and imports neither the application nor Redis/model clients; it starts without the application telemetry preload. The image must contain `main.mjs`, `telemetry.mjs`, and `migrate.mjs`, plus production `typeorm` and `pg` dependencies. Verify the built image at the configured UID with a disposable database before rollout.

Serialize releases targeting a database; a Helm hook is not a cross-release database lock. Existing replicas may still run during a pre-upgrade migration: use backward-compatible expand/contract migrations, not destructive changes. Rollback does not revert schema. Back up PostgreSQL and test restore before schema changes; choose any manual revert only after checking compatibility and data loss.

Readiness checks PostgreSQL and Redis; liveness is dependency-free after bootstrap. Startup checks applied migrations without modifying the schema. Kafka is required before HTTP startup, but ongoing Kafka connectivity is not part of readiness. Verify broker permissions, retained deletion events, consumer lag and cleanup failure alerts.

Shared messages may contain sensitive note content. Restrict database/backup access and encryption, establish retention with workspace owners, and monitor storage. Session deletion cascades messages/runs; workspace-deletion consumption does the same, including active runs. Backups retain deleted data until backup expiry. There is no automatic age-based retention or generation/editor-review recovery. Redis and PostgreSQL restores must be coordinated: old tokens must not resume against restored history; drain generation and fence/expire active runs before reopening traffic.

The service trusts gateway-injected identity headers. Restrict direct access and independently establish the edge identity boundary before exposure. Health endpoints can be excluded from this route using `route.exposeHealth: false`; that is not an authorization control. The AI route timeout defaults to 150 seconds, above the application default of 120 seconds; raise it when changing `NOTOPIA_AI_TIMEOUT_MS`. Verify upstream and idle timeouts and incremental SSE delivery across every gateway before deployment.

## Values

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| affinity | object | `{}` | Pod affinity |
| autoscaling.enabled | bool | `false` | Enable horizontal scaling |
| autoscaling.maxReplicas | int | `3` | Maximum replicas |
| autoscaling.minReplicas | int | `1` | Minimum replicas |
| autoscaling.targetCPUUtilizationPercentage | int | `80` | CPU utilization target |
| containerSecurityContext.readOnlyRootFilesystem | bool | `true` | Mount the container root filesystem read-only |
| env | object | `{}` | Plain environment |
| envFrom | list | `[]` | External environment sources |
| extraEnv | list | `[]` | Additional environment entries |
| extraVolumeMounts | list | `[]` | Additional volume mounts |
| extraVolumes | list | `[]` | Additional volumes |
| fullnameOverride | string | `""` | Override release name |
| image.digest | string | `""` | Immutable image digest |
| image.pullPolicy | string | `"IfNotPresent"` | Image pull policy |
| image.repository | string | `"ghcr.io/notopia-uit/ai"` | Image repository |
| image.tag | string | `"latest"` | Image version |
| imagePullSecrets | list | `[]` | Image pull secrets |
| istio.allowedPrincipals | list | `[]` | Allowed SPIFFE principals |
| istio.enabled | bool | `true` | Enable Istio workload policy |
| istio.ports | list | `["8086"]` | Protected workload ports |
| nameOverride | string | `""` | Override chart name |
| nodeSelector | object | `{}` | Node selector |
| notopia-common-chart | object | `{"global":{}}` | Common library configuration |
| otel.enabled | bool | `true` | Enable OpenTelemetry environment |
| otel.endpoint | string | `""` | Collector endpoint |
| otel.protocol | string | `"grpc"` | Collector protocol |
| otel.resourceAttributes | object | `{}` | Additional resource attributes |
| podAnnotations | object | `{}` | Additional pod annotations |
| podDisruptionBudget.enabled | bool | `false` | Enable disruption budget |
| podDisruptionBudget.minAvailable | int | `1` | Minimum available replicas |
| podLabels | object | `{}` | Additional pod labels |
| podSecurityContext.fsGroup | int | `1000` | Group owning supported writable volumes |
| podSecurityContext.runAsGroup | int | `1000` | Numeric primary group ID |
| podSecurityContext.runAsNonRoot | bool | `true` | Require the container to run as a non-root user |
| podSecurityContext.runAsUser | int | `1000` | Numeric user ID; image files must be readable and executable by this user |
| replicaCount | int | `1` | Number of replicas |
| resources.limits | object | `{"memory":"256Mi"}` | Container resource limits; memory must be an integer quantity (e.g. 256Mi or 2Gi), not fractional |
| resources.requests | object | `{"cpu":"50m","memory":"128Mi"}` | Container resource requests |
| route.enabled | bool | `true` | Create HTTPRoute |
| route.exposeHealth | bool | `true` | Forward health endpoints; false matches health without a backend, returning a gateway error |
| route.hostnames | list | `[]` | Route hostnames |
| route.parentRefs | list | `[]` | Gateway parent references |
| route.requestTimeout | string | `"150s"` | Maximum request duration; must exceed the AI request timeout |
| runtime | string | `"node"` | Application runtime |
| serviceAccount.annotations | object | `{}` | Service account annotations |
| serviceAccount.create | bool | `true` | Create service account |
| serviceAccount.name | string | `""` | Existing or created account name |
| tolerations | list | `[]` | Pod tolerations |

----------------------------------------------
Autogenerated from chart metadata using [helm-docs v1.14.2](https://github.com/norwoodj/helm-docs/releases/v1.14.2)
