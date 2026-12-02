---
url: /notopia/pr/443/deploy/kubernetes/document.md
---

# document

![Version: 0.0.0](https://img.shields.io/badge/Version-0.0.0-informational?style=flat-square)

## Requirements

| Repository | Name | Version |
|------------|------|---------|
| file://../notopia-common-chart | notopia-common-chart | 0.0.0 |

## Scaling safety

Redis configuration alone does not establish safe document scale-out: deletion and permission event delivery to every replica remains unresolved. Keep homelab at one replica until a separately approved fix and multi-replica integration test exist.

## Health route exposure

`route.exposeHealth: false` creates a more-specific health rule without a backend, preventing this route from forwarding `/document/health` and its descendants. Gateway API documentation specifies a gateway error response (404 or 500 depending on version), not an authorization response. Other routes, listeners, direct service access, URL normalization, and gateway implementation behavior remain outside this chart's control; use a gateway authorization policy when a security boundary is required.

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
| hooks.migrate.activeDeadlineSeconds | int | `300` | Migration deadline |
| hooks.migrate.resources | object | `{}` | Migration resources, defaults to pod resources; memory limit must be an integer quantity |
| hooks.seed.activeDeadlineSeconds | int | `300` | Seed deadline |
| hooks.seed.resources | object | `{}` | Seed resources, defaults to pod resources; memory limit must be an integer quantity |
| image.digest | string | `""` | Immutable image digest |
| image.pullPolicy | string | `"IfNotPresent"` | Image pull policy |
| image.repository | string | `"ghcr.io/notopia-uit/document"` | Image repository |
| image.tag | string | `"latest"` | Image version |
| imagePullSecrets | list | `[]` | Image pull secrets |
| istio.allowedPrincipals | list | `[]` | Allowed SPIFFE principals |
| istio.enabled | bool | `true` | Enable Istio workload policy |
| istio.ports | list | `["8082"]` | Protected workload ports |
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
| runtime | string | `"node"` | Application runtime |
| scaling.enabled | bool | `false` | Enable Hocuspocus Redis integration; not sufficient for safe scale-out |
| scaling.redisUrlSecret | object | `{"key":"url","name":""}` | Existing Redis URL secret |
| serviceAccount.annotations | object | `{}` | Service account annotations |
| serviceAccount.create | bool | `true` | Create service account |
| serviceAccount.name | string | `""` | Existing or created account name |
| tolerations | list | `[]` | Pod tolerations |

***

Autogenerated from chart metadata using [helm-docs v1.14.2](https://github.com/norwoodj/helm-docs/releases/v1.14.2)
