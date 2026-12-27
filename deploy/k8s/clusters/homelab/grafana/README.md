# Notopia observability

The `notopia-grafana` Flux Kustomization in the homelab repository loads this
directory into `monitoring` after `monitoring-grafana` is ready. It imports into
the Grafana instance labeled `grafana.internal/instance: grafana`.

Dashboards use the Grafana Operator `GrafanaManifest` CRD and Grafana's v2
dashboard API. They require an operator with `GrafanaManifest` support and a
Grafana instance serving `dashboard.grafana.app/v2` (tested locally with
Grafana 13.0.1). The folder must exist before the dashboards reconcile.

When replacing previously deployed `GrafanaDashboard` resources, their deletion
can delete the dashboards with the same UIDs after the new manifests have
reconciled. Allow the old resources to finish deletion before reconciling the
new manifests, then verify both dashboards are present in the Notopia folder.

- **Service Health** uses Kubernetes workload metrics and Tempo-generated span
  metrics in Prometheus. Request rate, errors and p95 reflect observed server
  spans. The Kafka panels measure consumer spans, which may cover batches.
- **Logs & Traces** uses Loki for Alloy's OTLP logs and web stdout, and Tempo to
  find recent, slow, or failed traces. Choose **Investigate selected range** to
  carry the service selection and exact time range across, or click a metric
  point to investigate its service in a ten-minute window. Use **Back to Service
  Health** to keep the narrowed view. The **Job runs** variable narrows queries
  to seed and migrate Job pods by pod name (`seed|migrate`); with **All**, their
  telemetry is included in the owning service's streams.
- Use a latency exemplar or a Loki entry's **View trace in Tempo** link to open
  a specific trace. In Tempo, **Logs for this span** searches for logs with the
  same trace ID. The trace table also has **Filter logs to this trace** links.
  These links require the application to propagate and record the trace ID;
  startup logs and web stdout may have none.

The companion GitOps configuration lives under `kubernetes/apps/monitoring/`
in the homelab repository. Trace metrics start with new spans after its Tempo
configuration reconciles. Prometheus retains metrics for seven days, while
Tempo retains traces for 24 hours; an older metric can remain visible after
its trace is gone.
