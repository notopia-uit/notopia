---
url: /notopia/deploy/kubernetes/authorization.md
---

# authorization

![Version: 0.0.0](https://img.shields.io/badge/Version-0.0.0-informational?style=flat-square)

## Requirements

| Repository | Name | Version |
|------------|------|---------|
| file://../notopia-common-chart | notopia-common-chart | 0.0.0 |

## Policy seeding and upgrades

The Deployment uses one replica and the `Recreate` strategy. The container uses
`/bin/sh` to run `./authorization seed-atomic` before starting the server, using
the same binary and database configuration. Use an immutable image digest and an
image containing the atomic policy seeder; an older image fails to start after
the old pod has stopped.
The chart rejects multiple replicas and autoscaling because membership changes
are not synchronized across authorization instances. Keep separate deployments,
manual seed jobs and other writers off the same database while it serves traffic.

For the first upgrade from a release without startup seeding, or a rollback to
one, use a supervised maintenance window:

1. Suspend the release and other controllers, block traffic, stop all
   authorization pods, and wait for their termination. Ensure no other seeders
   or policy writers can run. Back up the database.
2. Verify the intended image by digest. Run exactly one external seed using that
   image and the same database and secrets; wait for it to succeed. Use
   `seed-atomic` for a compatible image or `seed` for a legacy rollback image.
3. Deploy the corresponding chart, image, and values without automatic rollback
   across the legacy boundary. Verify the workload, policy, and access before
   restoring traffic. Keep controllers suspended and traffic blocked on failure.

Do not run legacy seed jobs while the service is running; they do not honor the
new policy guard. Helm retains old hook resources separately from the release:
after transition, inspect old seed Jobs and hook ServiceAccounts and remove them
only after confirming no job is running and they are no longer needed.

Recreate causes downtime on pod replacement. A failed seed prevents the server
from starting, and Kubernetes retries the container. Startup probes include the
time spent seeding; repeated timeouts or a missing command cause an outage. Monitor
startup failures and keep database backups. Existing HPAs or other controllers
must not scale this Deployment. Confirm seed, rollout and rollback behavior in
the target environment before enabling unattended reconciliation. Provide the
database secret and every secret referenced by `envFrom`, `extraEnv`, or image
pull configuration before starting the release.
The former `hooks.seed` and `hooks.migrate` values are no longer supported;
remove them from saved release values before upgrading.

After the database guard connection is lost, detection can take roughly five
seconds. A replacement or seeder that acquires the lock during that interval
can overlap a server still using its cached permissions.

## Values

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| affinity | object | `{}` | Pod affinity |
| autoscaling.enabled | bool | `false` | Must remain disabled; authorization does not synchronize replicas |
| autoscaling.maxReplicas | int | `3` | Maximum replicas |
| autoscaling.minReplicas | int | `1` | Minimum replicas |
| autoscaling.targetCPUUtilizationPercentage | int | `80` | CPU utilization target |
| containerSecurityContext.readOnlyRootFilesystem | bool | `true` | Mount the container root filesystem read-only |
| database.urlSecret | object | `{"key":"uri","name":""}` | Existing database URI secret |
| env | object | `{}` | Plain environment |
| envFrom | list | `[]` | External environment sources |
| extraEnv | list | `[]` | Additional environment entries |
| extraVolumeMounts | list | `[]` | Additional volume mounts |
| extraVolumes | list | `[]` | Additional volumes |
| fullnameOverride | string | `""` | Override release name |
| image.digest | string | `""` | Immutable image digest |
| image.pullPolicy | string | `"IfNotPresent"` | Image pull policy |
| image.repository | string | `"ghcr.io/notopia-uit/authorization"` | Image repository |
| image.tag | string | `"latest"` | Image version |
| imagePullSecrets | list | `[]` | Image pull secrets |
| istio.allowedPrincipals | list | `[]` | Allowed SPIFFE principals |
| istio.enabled | bool | `true` | Enable Istio workload policy |
| istio.ports | list | `["18089","28089"]` | Protected workload ports |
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
| replicaCount | int | `1` | Must be one; authorization membership state is held in memory |
| resources.limits | object | `{"memory":"256Mi"}` | Container resource limits; memory must be an integer quantity (e.g. 256Mi or 2Gi), not fractional |
| resources.requests | object | `{"cpu":"50m","memory":"64Mi"}` | Container resource requests |
| route.enabled | bool | `false` | Create HTTPRoute |
| route.exposeHealth | bool | `true` | Expose health endpoints |
| route.hostnames | list | `[]` | Route hostnames |
| route.parentRefs | list | `[]` | Gateway parent references |
| runtime | string | `"go"` | Application runtime |
| serviceAccount.annotations | object | `{}` | Service account annotations |
| serviceAccount.create | bool | `true` | Create service account |
| serviceAccount.name | string | `""` | Existing or created account name |
| tolerations | list | `[]` | Pod tolerations |

***

Autogenerated from chart metadata using [helm-docs v1.14.2](https://github.com/norwoodj/helm-docs/releases/v1.14.2)
