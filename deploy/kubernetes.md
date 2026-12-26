---
url: /notopia/deploy/kubernetes.md
---

# Kubernetes

Helm chart references for deploying Notopia services and the edge gateway. See also
the [deployment limitations](/developer/limitations/kubernetes-deployment).

To release container images, run the CI workflow manually on `main` and select
individual services or **Release all affected containers**. Nx checks each selected
service for changes since its latest tag for the chosen release type (development
or production). A service without a prior tag for that type is eligible for its
first release.
